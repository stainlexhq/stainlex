import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { StatuspageProblem } from '../enums/statuspage-problem.enum.js';
import { ImportWorld } from '../test-support/import-world.spec-support.js';
import {
  type IStandInAnswer,
  readRecorded,
  standInKey,
  statuspageOrigin,
} from '../test-support/statuspage-stand-in.spec-support.js';
import { StatuspageClient } from './statuspage-client.service.js';

const pagePath = '/pages/page00000001';

let world: ImportWorld;

beforeEach(async () => {
  world = await ImportWorld.open();
});

afterEach(() => world.close());

/** @returns a client that nothing but Statuspage holds up. */
function createClient(): StatuspageClient {
  const { access, pause, statuspage } = world;
  return new StatuspageClient({
    ...{ apiKey: standInKey, pause, clock: access.clock, httpRequester: statuspage },
    signal: new AbortController().signal,
    beforeRequest: () => Promise.resolve(),
  });
}

/** Makes the stand-in give the same answer to everything. */
function answerAlways(answer: IStandInAnswer): void {
  world.statuspage.answerFirst = (): IStandInAnswer => answer;
}

describe('StatuspageClient (F50, task 1801)', () => {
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

  it('calls no host but the one of the Statuspage API', async () => {
    const { statuspage } = world;
    const elsewhere = await ImportWorld.open();
    try {
      const location = `${elsewhere.statuspage.localOrigin}/v1${pagePath}`;
      answerAlways({ status: 302, body: '', headers: { location } });
      await expect(createClient().read(pagePath)).rejects.toMatchObject({
        problem: StatuspageProblem.noAnswer,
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
      problem: StatuspageProblem.tooBusy,
      message: expect.stringContaining(`(HTTP 429 for ${pagePath})`) as string,
    });
    expect(paths).toHaveLength(5);

    answerAlways({ status: 503, body: '<html>' });
    await expect(createClient().read(pagePath)).rejects.toMatchObject({
      problem: StatuspageProblem.noAnswer,
    });
    expect(paths).toHaveLength(10);

    const { badKey } = readRecorded<Record<string, IStandInAnswer>>('refusals');
    answerAlways(badKey ?? { status: 0, body: '' });
    await expect(createClient().read(pagePath)).rejects.toMatchObject({
      problem: StatuspageProblem.keyRefused,
    });
    expect(paths).toHaveLength(11);
  });

  it('refuses an answer that is no JSON', async () => {
    answerAlways({ status: 200, body: '<html>' });
    await expect(createClient().read(pagePath)).rejects.toMatchObject({
      problem: StatuspageProblem.answerUnknown,
    });
  });
});
