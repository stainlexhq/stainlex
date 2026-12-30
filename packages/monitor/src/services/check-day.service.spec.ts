import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { IDiagnostic } from '@stainlex/diagnostics';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  checkDayCountedRunsKept,
  checkDayWriteAttempts,
  checkDayWriteWaitLimitMs,
} from '../constants/check-day.constant.js';
import { sameObjectWriteGapMs } from '../constants/partial-run-write.constant.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import type { ICheckDay } from '../interfaces/i-check-day.js';
import type { IRunHistoryCheck } from '../interfaces/i-run-history-check.js';
import type { IRunHistoryRecord } from '../interfaces/i-run-history-record.js';
import type { IRunHistoryWriteScope } from '../interfaces/i-run-history-write-scope.js';
import type { IRunHistoryStore } from '../ports/run-history-store.port.js';
import { FakeClock, FakeTimer } from '../test-support/fake-time.spec-support.js';
import { CheckDayService } from './check-day.service.js';
import { parseCheckDayText, toCheckDayText } from './check-day-text.function.js';
import { CheckDayWriteService } from './check-day-write.service.js';
import { FileRunHistoryStore } from './file.run-history-store.js';
import {
  AnsweringNetwork,
  runToEnd,
  startRun,
  writeCheckDirectory,
  type ISpecAnswer,
  type ISpecRun,
} from './partial-run.spec-support.js';
import { RunHistoryPruneService } from './run-history-prune.service.js';
import { createRunHistoryProgress } from './run-write-progress.function.js';
import {
  SpecHost,
  VersionedHistoryStore,
  VersionedStateStore,
  type StoreBehaviour,
} from './versioned-stores.spec-support.js';

const { passed, failed, skipped, notRun } = MonitorCheckStatus;
const secondMs = 1000;
const directories: string[] = [];

afterEach(() => {
  vi.useRealTimers();
  directories.splice(0).forEach((directory) => rmSync(directory, { recursive: true, force: true }));
});

function historyDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'monitor-check-day-'));
  directories.push(directory);
  return directory;
}

const check = (
  name: string,
  status: MonitorCheckStatus,
  durationMs = 100,
  missedRuns = 0,
): IRunHistoryCheck => ({
  name,
  status,
  attempts: 1,
  durationMs,
  recovered: false,
  missedRuns,
  failure: null,
});

const record = (runId: string, checks: IRunHistoryCheck[]): IRunHistoryRecord => ({
  schemaVersion: 1,
  runId,
  location: 'default',
  label: 'nightly',
  startedAt: '2026-12-29T10:00:00.000Z',
  finishedAt: '2026-12-29T10:00:01.000Z',
  isFailing: false,
  deliveries: [],
  heartbeat: null,
  diagnosticCodes: [],
  checks,
});

/** 16 latency counts, zero but for those given by index. */
const buckets = (counts: Record<number, number>): number[] =>
  Array.from({ length: 16 }, (_, index) => counts[index] ?? 0);

describe('CheckDayService (F50 task 1708)', () => {
  const service = new CheckDayService();

  it('counts passed, failed, skipped and missed runs apart', () => {
    const runs = [
      [check('b', passed, 16), check('a', failed, 300_000)],
      [check('b', skipped, 5, 3), check('a', notRun, 7, 9), check('c', notRun)],
      [check('b', failed, 17, 1)],
    ];
    const day = runs.reduce<ICheckDay | null>(
      (before, checks, index) => service.countRun(before, `r${index}`, [checks]),
      null,
    );
    expect(day).toEqual({
      schemaVersion: 1,
      countedRuns: [0, 1, 2].map((index) => ({ runId: `r${index}`, write: 1 })),
      checks: {
        a: { passed: 0, failed: 1, skipped: 0, missed: 0, latencyBuckets: buckets({ 15: 1 }) },
        b: { passed: 1, failed: 1, skipped: 1, missed: 4, latencyBuckets: buckets({ 0: 1, 1: 1 }) },
      },
    });
    expect(Object.keys(day?.checks ?? {})).toEqual(['a', 'b']);
  });

  it('replaces what a run counted before, and names only the newest runs', () => {
    const first = [check('a', passed)];
    const second = [check('a', passed, 100, 2), check('b', failed)];
    const other = service.countRun(null, 'other', [[check('a', passed)]]);
    const day = service.countRun(service.countRun(other, 'r', [first]), 'r', [first, second]);
    expect(day.checks.a).toMatchObject({ passed: 2, missed: 2 });
    expect(day.checks.b).toMatchObject({ failed: 1 });
    expect(day.countedRuns).toEqual([
      { runId: 'other', write: 1 },
      { runId: 'r', write: 2 },
    ]);
    // The first write never landed, so the second takes nothing away.
    expect(service.countRun(other, 'r', [first, second]).checks.a).toMatchObject({ passed: 2 });

    const many = Array.from({ length: 30 }, (_, index) => `r${index}`).reduce<ICheckDay | null>(
      (before, runId) => service.countRun(before, runId, [first]),
      null,
    );
    expect(many?.countedRuns).toHaveLength(checkDayCountedRunsKept);
    expect(many?.countedRuns.at(-1)?.runId).toBe('r29');
    expect(many?.checks.a?.passed).toBe(30);
  });

  it('leaves a day a newer stainlex wrote as it is, and reads damaged content as content', () => {
    const newer = parseCheckDayText('{"schemaVersion":2}', '2026-12-29', 'v1');
    expect(newer).toMatchObject({ day: null, isAccessFailure: true, revision: 'v1' });
    expect(newer.problem).toContain('schema version 2');
    for (const text of ['{"sc', '[]', '{"schemaVersion":1,"countedRuns":[],"checks":{"a":{}}}']) {
      expect(parseCheckDayText(text, '2026-12-29', 'v1')).toMatchObject({
        day: null,
        isAccessFailure: false,
      });
    }
    const day = service.countRun(null, 'r', [[check('a', passed)]]);
    expect(parseCheckDayText(toCheckDayText(day), '2026-12-29', null).day).toEqual(day);
  });
});

/** One write of a spec's run. */
type SpecRunWrite = (names: string[], partialSignal?: AbortSignal) => Promise<IDiagnostic[]>;

describe('CheckDayWriteService (F50 task 1708)', () => {
  const clock = new FakeClock(new Date('2026-12-29T10:00:00.000Z'));
  const timer = new FakeTimer(clock);
  const scopeOf = (store: IRunHistoryStore): IRunHistoryWriteScope => ({
    store,
    history: 'history',
    keepDays: 30,
    failureDetailKept: 100,
    clock,
    timer,
    redactionSet: { secrets: [] },
    progress: createRunHistoryProgress(),
  });
  const createStore = (): VersionedHistoryStore => new VersionedHistoryStore(new SpecHost());
  /** A run of its own over the store: each call is one of its writes, with every check named passed. */
  const createRun = (store: IRunHistoryStore, runId: string): SpecRunWrite => {
    const scope = scopeOf(store);
    return async (names, partialSignal) => {
      const checks = names.map((name) => check(name, passed));
      const { warnings } = await new CheckDayWriteService().countRun(record(runId, checks), {
        ...scope,
        partialSignal,
      });
      return warnings;
    };
  };
  const passedOf = (store: VersionedHistoryStore): number[] =>
    Object.values(store.dayValues[0]?.[1].checks ?? {}).map((figures) => figures.passed);

  it('counts each run once when two write in turn on one day, with one read a run and one more after a conflict', async () => {
    const store = createStore();
    const [first, second] = [createRun(store, 'r1'), createRun(store, 'r2')];
    expect(await first(['a'])).toEqual([]);
    expect(await second(['a'])).toEqual([]);
    expect(store.dayReads).toBe(2);
    expect(await first(['a', 'b'])).toEqual([]);
    expect(await second(['a', 'b'])).toEqual([]);
    expect(await first(['a', 'b', 'c'])).toEqual([]);
    expect(passedOf(store)).toEqual([2, 2, 1]);
    expect(store.dayReads).toBe(5);
  });

  it('counts a run once when the answer to a write was lost, also after another run wrote', async () => {
    const store = createStore();
    const [first, second] = [createRun(store, 'r1'), createRun(store, 'r2')];
    store.dayScript.behaviours.push('loseAnswer');
    expect((await first(['a'])).map(({ code }) => code)).toEqual(['Monitor/HistoryUnwritable']);
    expect(await second(['a'])).toEqual([]);
    expect(await first(['a', 'b'])).toEqual([]);
    expect(passedOf(store)).toEqual([2, 1]);
  });

  it.each([
    [checkDayWriteAttempts - 1, []],
    [checkDayWriteAttempts, ['Monitor/HistoryUnwritable']],
  ])('after %i writes of other runs during its own, raises %j', async (others, codes) => {
    const store = createStore();
    const readDay = store.readDay.bind(store);
    let written = 0;
    const lateRun = createRun(store, 'late');
    vi.spyOn(store, 'readDay').mockImplementation(async (location, date) => {
      const read = await readDay(location, date);
      if (written < others) {
        written += 1;
        // Another run's write lands after this read, so the write that follows the read is refused.
        const day = new CheckDayService().countRun(read.day, `r${written}`, [[check('a', passed)]]);
        await store.writeDay(location, date, day, read.revision);
      }
      return read;
    });
    expect((await lateRun(['a'])).map(({ code }) => code)).toEqual(codes);
    expect(passedOf(store)).toEqual([checkDayWriteAttempts]);
  });

  it('waits a second and writes again when the store takes no more writes for now, for ten seconds at most', async () => {
    const store = createStore();
    store.dayScript.behaviours.push('throttle', 'throttle');
    expect(await createRun(store, 'r1')(['a'])).toEqual([]);
    expect(passedOf(store)).toEqual([1]);
    expect(timer.waits).toEqual([sameObjectWriteGapMs, sameObjectWriteGapMs]);

    timer.waits.length = 0;
    store.dayScript.behaviours.push(
      'keep',
      ...Array.from({ length: checkDayWriteAttempts }, (): StoreBehaviour => 'throttle'),
    );
    expect(await createRun(store, 'r2')(['a'])).toMatchObject([
      {
        code: 'Monitor/HistoryUnwritable',
        message: expect.stringContaining('too many writes') as string,
      },
    ]);
    expect(timer.waits).toHaveLength(checkDayWriteWaitLimitMs / sameObjectWriteGapMs);
  });

  it('makes no further store call once it was given up while it waited', async () => {
    const store = createStore();
    store.dayScript.behaviours.push('throttle');
    const given = new AbortController();
    vi.spyOn(timer, 'wait').mockImplementationOnce(() => {
      given.abort();
      return Promise.resolve();
    });
    await createRun(store, 'r1')(['a'], given.signal);
    expect(store.dayReads).toBe(1);
    expect(store.dayScript.writes).toHaveLength(1);
  });

  it('makes no further store call once it was given up, and leaves a day it cannot reach alone', async () => {
    const store = createStore();
    const given = new AbortController();
    given.abort();
    expect(await createRun(store, 'r1')(['a'], given.signal)).toEqual([]);
    expect(store.dayScript.writes).toEqual([]);
    vi.spyOn(store, 'readDay').mockResolvedValue({
      date: '2026-12-29',
      day: null,
      problem: 'denied',
      revision: null,
      isAccessFailure: true,
    });
    expect(await createRun(store, 'r2')(['a'])).toMatchObject([
      {
        code: 'Monitor/HistoryUnreadable',
        message: 'The daily file of 2026-12-29 cannot be read, so it was not updated: denied.',
      },
    ]);
    expect(store.dayScript.writes).toEqual([]);
  });

  it('keeps 400 days when keepDays is 30', async () => {
    const directory = historyDirectory();
    const store = new FileRunHistoryStore(directory);
    const day = new CheckDayService().countRun(null, 'r', [[check('a', passed)]]);
    const daysAgo = (days: number): string =>
      new Date(Date.UTC(2026, 11, 29) - days * 86_400_000).toISOString().slice(0, 10);
    for (const days of [0, 29, 30, 399, 400, 500]) {
      await store.writeDay('default', daysAgo(days), day, null);
      await store.writeRecord({
        ...record(`r${days}`, []),
        startedAt: `${daysAgo(days)}T10:00:00.000Z`,
      });
    }
    const read = { summary: null, problem: null, revision: null, isAccessFailure: false };
    const scope = scopeOf(store);
    expect(await new RunHistoryPruneService().pruneOnFirstRunOfDay('default', read, scope)).toEqual(
      [],
    );
    expect(readdirSync(join(directory, 'history', 'days', 'default'))).toEqual(
      [399, 30, 29, 0].map((days) => `${daysAgo(days)}.json`),
    );
    expect(readdirSync(join(directory, 'history', 'runs', 'default'))).toEqual(
      [29, 0].map(daysAgo),
    );
  });
});

describe('the daily files of runs that write while their checks go (F50 task 1708)', () => {
  const passing: ISpecAnswer = { status: 200, afterMs: 0 };

  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'],
      now: new Date('2026-12-28T23:59:50.000Z'),
    });
  });

  it('loses no run when two partial writes cross midnight', async () => {
    const host = new SpecHost();
    const answers = {
      a: passing,
      b: { status: 500, afterMs: 20 * secondMs },
      c: { status: 200, afterMs: 40 * secondMs },
    };
    const run: ISpecRun & { historyStore: VersionedHistoryStore } = {
      directory: writeCheckDirectory(Object.keys(answers)),
      network: new AnsweringNetwork(host, answers),
      stateStore: new VersionedStateStore(host),
      historyStore: new VersionedHistoryStore(host),
    };
    await runToEnd(startRun(run));
    // 00:00:05 and 00:00:20 of the next day, and the end.
    expect(run.historyStore.dayScript.writes).toHaveLength(3);
    expect(run.historyStore.dayReads).toBe(1);
    await runToEnd(
      startRun({
        ...run,
        network: new AnsweringNetwork(host, { a: passing, b: passing, c: passing }),
      }),
    );
    const figures = run.historyStore.dayValues.map(([date, { checks }]) => [
      date,
      Object.values(checks).map((counted) => [counted.passed, counted.failed]),
    ]);
    expect(figures).toEqual([
      [
        '2026-12-28',
        [
          [1, 0],
          [0, 1],
          [1, 0],
        ],
      ],
      [
        '2026-12-29',
        [
          [1, 0],
          [1, 0],
          [1, 0],
        ],
      ],
    ]);
  });
});
