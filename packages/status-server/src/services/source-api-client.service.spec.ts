import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { statuspageApi } from '../constants/statuspage-api.constant.js';
import { SourceProblem } from '../enums/source-problem.enum.js';
import type { IStatuspagePage } from '../interfaces/i-statuspage-page.js';
import { ImportWorld } from '../test-support/import-world.spec-support.js';
import {
  type IStandInAnswer,
  readRecorded,
  standInKey,
  statuspageOrigin,
} from '../test-support/statuspage-stand-in.spec-support.js';
import { SourceApiClient } from './source-api-client.service.js';
import { StatuspageAccountService } from './statuspage-account.service.js';

const pagePath = '/pages/page00000001';

let world: ImportWorld;

beforeEach(async () => {
  world = await ImportWorld.open();
});

afterEach(() => world.close());

/** @returns a client that nothing but Statuspage holds up. */
function createClient(): SourceApiClient {
  const { access, pause, statuspage } = world;
  return new SourceApiClient({
    ...{
      api: statuspageApi,
      apiKey: standInKey,
      pause,
      clock: access.clock,
      httpRequester: statuspage,
    },
    signal: new AbortController().signal,
    beforeRequest: () => Promise.resolve(),
  });
}

/** Makes the stand-in give the same answer to everything. */
function answerAlways(answer: IStandInAnswer): void {
  world.statuspage.answerFirst = (): IStandInAnswer => answer;
}

describe('SourceApiClient (F50, task 1801)', () => {
  it('asks once a second and goes on after a 429', async () => {
    const { requestTimes, statuspage } = world;
    const busyStatuses = new Map([
      [100, 429],
      [101, 420],
    ]);
    statuspage.answerFirst = (): IStandInAnswer | null => {
      const status = busyStatuses.get(statuspage.paths.length);
      return status === undefined ? null : { status, body: '' };
    };
    const client = createClient();

    for (let count = 0; count < 200; count += 1) {
      expect((await client.read(pagePath)).status).toBe(200);
    }

    const gaps = requestTimes.slice(1).map((time, place) => time - (requestTimes[place] ?? 0));
    expect(gaps).toHaveLength(201);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(1_000);
    expect(gaps.filter((gap) => gap > 1_200)).toEqual([60_000, 60_000]);
    // The limit holds for any 60 seconds, not for each minute of the clock.
    for (const from of requestTimes) {
      const within = requestTimes.filter((time) => time >= from && time < from + 60_000);
      expect(within.length).toBeLessThanOrEqual(60);
    }
  });

  it('waits as long as the service says, and never longer than ten minutes', async () => {
    const { access, requestTimes, statuspage } = world;
    /** @returns how long it waits after a 429 with these headers. */
    const measureWait = async (headers: Record<string, string>): Promise<number> => {
      const { length: askedBefore } = requestTimes;
      statuspage.answerFirst = (): IStandInAnswer | null =>
        requestTimes.length === askedBefore + 1 ? { status: 429, body: '', headers } : null;
      await createClient().read(pagePath);
      const [first = 0, second = 0] = requestTimes.slice(askedBefore);
      return second - first;
    };

    expect(await measureWait({ 'Retry-After': '7' })).toBe(7_000);
    expect(await measureWait({ 'Retry-After': '290' })).toBe(290_000);
    expect(await measureWait({ 'Retry-After': '86400' })).toBe(600_000);
    // It never asks faster than usual.
    expect(await measureWait({ 'Retry-After': '0' })).toBe(statuspageApi.intervalMs);
    expect(await measureWait({ 'Retry-After': 'soon' })).toBe(60_000);
    expect(await measureWait({ 'RateLimit-Reset': '120' })).toBe(120_000);
    const later = new Date(access.clock.now().getTime() + 91_100).toUTCString();
    expect(await measureWait({ 'Retry-After': later })).toBeGreaterThan(80_000);
  });

  it('says that it is still at work while it waits long, and can be stopped', async () => {
    const { access, pause, statuspage } = world;
    const signs: number[] = [];
    const stop = new AbortController();
    const client = new SourceApiClient({
      ...{ api: statuspageApi, apiKey: standInKey, clock: access.clock, pause },
      ...{ httpRequester: statuspage, signal: stop.signal },
      beforeRequest: (): Promise<void> => {
        signs.push(access.clock.now().getTime());
        if (signs.length === 6) stop.abort();
        return Promise.resolve();
      },
    });
    answerAlways({ status: 429, body: '', headers: { 'Retry-After': '600' } });

    await expect(client.read(pagePath)).rejects.toMatchObject({ name: 'AbortError' });

    expect(statuspage.paths).toHaveLength(1);
    const gaps = signs.slice(1).map((time, place) => time - (signs[place] ?? 0));
    expect(gaps).toHaveLength(5);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(60_000);
  });

  it('calls no host but the one of the Statuspage API', async () => {
    const { statuspage } = world;
    const elsewhere = await ImportWorld.open();
    try {
      const location = `${elsewhere.statuspage.localOrigin}/v1${pagePath}`;
      answerAlways({ status: 302, body: '', headers: { location } });
      await expect(createClient().read(pagePath)).rejects.toMatchObject({
        problem: SourceProblem.noAnswer,
      });
      expect(elsewhere.statuspage.paths).toEqual([]);
    } finally {
      await elsewhere.close();
    }

    statuspage.answerFirst = (): null => null;
    await world.read();
    expect(statuspage.urls.length).toBeGreaterThan(20);
    const origins = new Set(statuspage.urls.map((url) => new URL(url).origin));
    expect([...origins]).toEqual([statuspageOrigin]);
  });

  it('stops after five tries, and at once when the key is refused', async () => {
    const { paths } = world.statuspage;
    answerAlways({ status: 429, body: '' });
    await expect(createClient().read(pagePath)).rejects.toMatchObject({
      problem: SourceProblem.tooBusy,
      message: expect.stringContaining(`(HTTP 429 for ${pagePath})`) as string,
    });
    expect(paths).toHaveLength(5);

    answerAlways({ status: 503, body: '<html>' });
    await expect(createClient().read(pagePath)).rejects.toMatchObject({
      problem: SourceProblem.noAnswer,
    });
    expect(paths).toHaveLength(10);

    const { badKey } = readRecorded<Record<string, IStandInAnswer>>('refusals');
    answerAlways(badKey ?? { status: 0, body: '' });
    await expect(createClient().read(pagePath)).rejects.toMatchObject({
      problem: SourceProblem.keyRefused,
    });
    expect(paths).toHaveLength(11);
  });

  it('refuses an answer that is no JSON', async () => {
    answerAlways({ status: 200, body: '<html>' });
    await expect(createClient().read(pagePath)).rejects.toMatchObject({
      problem: SourceProblem.answerUnknown,
    });
  });

  it('waits for the reset when nothing remains, whatever the answer failed of', async () => {
    const { requestTimes, statuspage } = world;
    statuspage.answerFirst = (): IStandInAnswer | null =>
      requestTimes.length === 1
        ? {
            ...{ status: 503, body: '' },
            headers: { 'RateLimit-Remaining': '0', 'RateLimit-Reset': '240' },
          }
        : null;

    await createClient().read(pagePath);

    const [first = 0, second = 0] = requestTimes;
    expect(second - first).toBe(240_000);
  });

  it('stops when a list has no end, since it gives the same rows again and again', async () => {
    const rows = [{ id: 'component001' }, { id: 'component002' }];
    answerAlways({ status: 200, body: rows });
    const client = createClient();

    expect((await client.read('/list?per_page=2&page=1')).document).toEqual(rows);
    answerAlways({ status: 200, body: rows.toReversed() });
    await expect(client.read('/list?per_page=2&page=2')).rejects.toMatchObject({
      problem: SourceProblem.listEndless,
    });
    // Another list may have the same rows, and the end of one is as empty as that of another.
    expect((await client.read('/other?per_page=2&page=1')).document).toHaveLength(2);
    answerAlways({ status: 200, body: [] });
    await client.read('/list?per_page=2&page=3');
    expect((await client.read('/list?per_page=2&page=4')).document).toEqual([]);
  });

  it('knows after a stop what the page before had', async () => {
    answerAlways({ status: 200, body: [{ id: 'component002' }, { id: 'component001' }] });
    const { lastIds } = await createClient().read('/list?page=1');

    await expect(createClient().read('/list?page=2', lastIds)).rejects.toMatchObject({
      problem: SourceProblem.listEndless,
    });
    expect((await createClient().read('/list?page=2', '["other"]')).lastIds).toBe(lastIds);
  });
});

describe('StatuspageAccountService (F50, hub design H7)', () => {
  it('takes a list of pages that is the same again for the whole of it', async () => {
    const { access, pause, statuspage } = world;
    const page = readRecorded<IStatuspagePage>('page');
    answerAlways({ status: 200, body: [page] });
    const accounts = new StatuspageAccountService({
      ...{ clock: access.clock, httpRequester: statuspage, pause },
    });

    const { signal } = new AbortController();
    const pages = await accounts.listPages({ apiKey: standInKey, signal });

    expect(pages.map(({ id }) => id)).toEqual([page.id]);
  });
});
