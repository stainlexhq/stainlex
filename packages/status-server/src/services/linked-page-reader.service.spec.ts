import { type ILinkedPageRead, LinkedPageState } from '@stainlex/status';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  describeLiveFile,
  describeOpenIncident,
  htmlAnswer,
  openstatusSummary,
  oracleStatus,
  stainlexSummary,
  statuspageSummary,
} from '../../../status/src/test-support/linked-answers.spec-support.js';
import { linkedPageWords } from '../constants/linked-page-words.constant.js';
import { GuardedFetchProblem } from '../enums/guarded-fetch-problem.enum.js';
import type { ILinkedPageAnswer } from '../interfaces/i-linked-page-answer.js';
import { HandClock } from '../test-support/admin-access.spec-support.js';
import {
  FakeGuardedFetch,
  type HostAnswer,
  type HostRule,
} from '../test-support/fake-guarded-fetch.spec-support.js';
import { LinkedPageReaderService } from './linked-page-reader.service.js';

const host = 'status.vendor.example';
const url = `https://${host}`;
const summaryPath = '/api/v2/summary.json';
const minuteMs = 60_000;

let clock: HandClock;
let guardedFetch: FakeGuardedFetch;
let reader: LinkedPageReaderService;

beforeEach(() => {
  clock = new HandClock();
  // The clock starts at midnight, and the first read of a day asks for more.
  clock.advance(12 * 60 * minuteMs);
  guardedFetch = new FakeGuardedFetch();
  reader = new LinkedPageReaderService(guardedFetch, clock);
});

/** @returns what a good read a minute ago left behind. */
function describeRead(changes: Partial<ILinkedPageRead> = {}): ILinkedPageRead {
  const atMs = clock.now().getTime() - minuteMs;
  return {
    ...{ linkedPageId: 'vendor000001', state: LinkedPageState.operational, stateSince: atMs },
    ...{ readAt: atMs, triedAt: atMs, retryAt: null, problem: null },
    ...{ isLiveFileThere: 0, entityTag: null, isTold: 0 },
    ...changes,
  };
}

/** Reads the host once, which serves these files and answers 404 to all else. */
function readFiles(
  files: Readonly<Record<string, HostAnswer | GuardedFetchProblem>>,
  previous?: ILinkedPageRead,
): Promise<ILinkedPageAnswer> {
  const rule: HostRule = (path) => files[path] ?? { status: 404 };
  guardedFetch.rules.set(host, rule);
  return reader.read(url, previous);
}

/** @returns the paths that were asked for. */
function takePaths(): string[] {
  return guardedFetch.requests.splice(0).map(({ address }) => new URL(address).pathname);
}

describe('LinkedPageReaderService (F50, task 1854)', () => {
  it('reads the state, and asks for live.json when it does not know the page', async () => {
    const answer = await readFiles({ [summaryPath]: { text: statuspageSummary } });

    expect(answer).toEqual({
      ...{ state: LinkedPageState.operational, problem: null, isLiveFileThere: false },
      ...{ entityTag: null, retryAtMs: null },
    });
    expect(takePaths()).toEqual([summaryPath, '/live.json']);
  });

  it('tries status.json in the same turn when there is no summary.json', async () => {
    const answer = await readFiles({ '/api/v2/status.json': { text: oracleStatus } });
    expect(answer.state).toBe(LinkedPageState.operational);
  });

  it('sends the last entity tag, and takes 304 for the state it has', async () => {
    const previous = describeRead({ entityTag: '"v1"', state: LinkedPageState.degraded });
    const answer = await readFiles({ [summaryPath]: { status: 304 } }, previous);

    expect(guardedFetch.requests).toHaveLength(1);
    expect(guardedFetch.requests[0]).toMatchObject({ entityTag: '"v1"', maxBytes: 512 * 1024 });
    expect(answer).toMatchObject({ state: LinkedPageState.degraded, entityTag: '"v1"' });
  });

  it('takes a 304 that nobody asked for as no state', async () => {
    const answer = await readFiles({ [summaryPath]: { status: 304 } }, describeRead());
    expect(answer).toMatchObject({ state: null, problem: linkedPageWords.noState });
  });

  it('keeps no entity tag of an answer without a state, nor one that is very long', async () => {
    const bad = await readFiles({ [summaryPath]: { text: htmlAnswer, entityTag: '"bad"' } });
    expect(bad).toMatchObject({ state: null, entityTag: null });
    const entityTag = `"${'x'.repeat(5_000)}"`;
    const long = await readFiles({ [summaryPath]: { text: statuspageSummary, entityTag } });
    expect(long).toMatchObject({ state: LinkedPageState.operational, entityTag: null });
  });

  it('believes no green of a stainlex page whose live.json is old or cannot be read, also with an entity tag', async () => {
    const summary = { text: stainlexSummary, entityTag: '"v1"' };
    const live = { text: describeLiveFile(clock.now()) };
    const known = describeRead({ isLiveFileThere: 1, entityTag: '"v1"' });
    const well = await readFiles({ [summaryPath]: summary, '/live.json': live }, known);
    expect(well).toMatchObject({ state: LinkedPageState.operational, isLiveFileThere: true });
    expect(guardedFetch.requests[0]?.entityTag).toBeUndefined();

    clock.advance(11 * minuteMs);
    const old = await readFiles({ [summaryPath]: summary, '/live.json': live }, known);
    expect(old).toMatchObject({ state: null, isLiveFileThere: true });
    for (const answer of [GuardedFetchProblem.noAnswer, { status: 503 }, { text: htmlAnswer }]) {
      const read = await readFiles({ [summaryPath]: summary, '/live.json': answer }, known);
      expect(read).toMatchObject({ state: null, isLiveFileThere: true });
    }
  });

  it('asks for live.json once a day where there was none, and again next minute where nobody could say', async () => {
    const files = { [summaryPath]: { text: statuspageSummary } };
    await readFiles(files, describeRead());
    expect(takePaths()).toEqual([summaryPath]);
    await readFiles(files, describeRead({ triedAt: clock.now().getTime() - 24 * 60 * minuteMs }));
    expect(takePaths()).toEqual([summaryPath, '/live.json']);

    const unclear = await readFiles({ ...files, '/live.json': GuardedFetchProblem.noAnswer });
    expect(unclear.isLiveFileThere).toBeNull();
  });

  it('believes no green of a page while nobody can say whether it has a live.json, and keeps its trouble', async () => {
    for (const live of [GuardedFetchProblem.noAnswer, { status: 503 }, { status: 429 }]) {
      const well = await readFiles({
        [summaryPath]: { text: statuspageSummary },
        '/live.json': live,
      });
      expect(well).toMatchObject({ state: null, isLiveFileThere: null });
      expect(well.problem).toBe(linkedPageWords.readFailures.liveFileOld);
      const bad = await readFiles({
        [summaryPath]: { text: openstatusSummary },
        '/live.json': live,
      });
      expect(bad.state).toBe(LinkedPageState.degraded);
    }
    const knownWithout = describeRead({ triedAt: clock.now().getTime() - 24 * 60 * minuteMs });
    const daily = await readFiles(
      { [summaryPath]: { text: statuspageSummary }, '/live.json': { status: 503 } },
      knownWithout,
    );
    expect(daily).toMatchObject({ state: LinkedPageState.operational, isLiveFileThere: false });
  });

  it('waits as long as Retry-After says, ten minutes at most', async () => {
    const nowMs = clock.now().getTime();
    const readWait = async (status: number, retryAfter: string): Promise<number | null> => {
      const { retryAtMs } = await readFiles({ [summaryPath]: { status, retryAfter } });
      return retryAtMs === null ? null : retryAtMs - nowMs;
    };

    expect(await readWait(429, '120')).toBe(2 * minuteMs);
    expect(await readWait(503, new Date(nowMs + 3 * minuteMs).toUTCString())).toBe(3 * minuteMs);
    expect(await readWait(503, '99999999999999999999')).toBe(10 * minuteMs);
    for (const [status, retryAfter] of [
      [503, 'soon'],
      [503, '-5'],
      [503, new Date(nowMs - minuteMs).toUTCString()],
      [500, '120'],
    ] as const) {
      expect(await readWait(status, retryAfter)).toBeNull();
    }
  });

  it('shares eight seconds among all files of a page', async () => {
    guardedFetch.rules.set(host, (path) => {
      clock.advance(5_000);
      return path === summaryPath ? { text: statuspageSummary } : { status: 404 };
    });
    await reader.read(url, undefined);
    expect(guardedFetch.requests.map(({ timeoutMs }) => timeoutMs)).toEqual([8_000, 3_000]);
  });

  it('says one and the same of a name that is unknown, private or silent, and no word of the other page', async () => {
    const problems = await Promise.all(
      [
        GuardedFetchProblem.addressNotPublic,
        GuardedFetchProblem.nameUnknown,
        GuardedFetchProblem.noAnswer,
      ].map(async (problem) => (await readFiles({ [summaryPath]: problem })).problem),
    );
    expect(new Set(problems).size).toBe(1);

    const hostile = {
      status: { indicator: '<b>sentinel</b>' },
      incidents: [describeOpenIncident('x')],
    };
    const read = await readFiles({ [summaryPath]: { text: JSON.stringify(hostile) } });
    expect(read.problem).toBe(linkedPageWords.noState);
  });
});
