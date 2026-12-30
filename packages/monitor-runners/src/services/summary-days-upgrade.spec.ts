import {
  createRunHistoryProgress,
  DashboardModelService,
  GlobalTimer,
  RunHistoryService,
  toCheckDayText,
  toRunHistoryText,
  type IAlertClaimStore,
  type IRunHistoryStore,
  type IRunHistorySummary,
} from '@stainlex/monitor';
import { afterEach, describe, expect, it } from 'vitest';

import { d1DayTableSql } from '../constants/d1-statements.constant.js';
import { D1RunHistoryStore } from './d1.run-history-store.js';
import {
  cleanUpHistoryStores,
  d1Schema,
  historyStoreBuilders,
  readOldD1Schema,
} from './history-stores.spec-support.js';
import {
  buildDetail,
  buildRealisticCheckSummary,
  specLocation,
} from './run-history.spec-support.js';
import { SqliteD1Database } from './sqlite-d1.spec-support.js';

afterEach(cleanUpHistoryStores);

const today = '2026-11-30';

/** A summary as stainlex 0.4 wrote it: each check with 30 days of 1,440 runs, 3 of them failed, today's included. */
const buildOldSummary = (names: string[]): IRunHistorySummary => ({
  schemaVersion: 1,
  location: specLocation,
  updatedAt: `${today}T09:00:00.000Z`,
  checks: names.map((name) => buildRealisticCheckSummary(name, 30)),
});

/** Records run number `index` of today, in which every check failed, writing twice as a long run does. */
async function recordRun(
  store: IRunHistoryStore,
  index: number,
  names: string[],
  isAlone = true,
): Promise<string[]> {
  const startedAt = `${today}T10:${String(index).padStart(2, '0')}:00.000Z`;
  const progress = createRunHistoryProgress();
  const writeRun = async (partialSignal?: AbortSignal): Promise<string[]> => {
    const diagnostics = await new RunHistoryService().record(
      {
        report: {
          schemaVersion: 1,
          label: 'nightly',
          startedAt,
          finishedAt: startedAt,
          isFailing: true,
          checks: names.map((name) => buildDetail(name, startedAt, `run-${index}`).check),
          notifications: [],
          diagnostics: [],
        },
        runId: `run-${index}`,
        location: specLocation,
        deliveries: [],
        heartbeat: null,
      },
      {
        store,
        history: 'history',
        keepDays: 30,
        failureDetailKept: 100,
        clock: { now: () => new Date(startedAt) },
        timer: new GlobalTimer(),
        redactionSet: { secrets: [] },
        progress,
        partialSignal,
      },
    );
    return diagnostics.map(({ code, message }) => `${code} ${message}`);
  };
  const partial = await writeRun(new AbortController().signal);
  if (isAlone) {
    expect(partial).toEqual([]);
  }
  return writeRun();
}

/** How many runs of a check each stored day counts as passed and as failed. */
const readCounts = async (store: IRunHistoryStore, name: string): Promise<number[][]> =>
  (await store.readDays(specLocation, '2026-01-01', today)).map(({ day }) => [
    day?.checks[name]?.passed ?? 0,
    day?.checks[name]?.failed ?? 0,
  ]);

/** The same for 30 days as they were, with `runs` more failures today. */
const expectedCounts = (runs: number): number[][] =>
  Array.from({ length: 30 }, (_, index) => [1437, index === 29 ? 3 + runs : 3]);

describe.each(Object.entries(historyStoreBuilders))(
  'the days of an old summary in %s (F50 task 1709)',
  (name, build) => {
    it('are moved into daily files over a few runs, each once', async () => {
      const store = await build();
      await store.writeSummary(buildOldSummary(['a', 'b']), null);
      for (const index of [0, 1, 2, 3]) {
        expect(await recordRun(store, index, ['a', 'b'])).toEqual([]);
      }
      expect(await readCounts(store, 'a')).toEqual(expectedCounts(4));
      expect(await readCounts(store, 'b')).toEqual(expectedCounts(4));
      const { summary } = await store.readSummary(specLocation);
      expect(summary?.checks.map(({ days }) => days)).toEqual([[], []]);
      expect(summary?.daysUpdatedAt).toBeUndefined();
    });

    it('are moved once when two runs move them at the same time', async () => {
      const store = await build();
      await store.writeSummary(buildOldSummary(['a']), null);
      // The R2 binding has no confirmed create-only write, so there the first run makes the files alone.
      if (name === 'R2') {
        await recordRun(store, 9, ['a']);
      }
      await Promise.all([0, 1].map((index) => recordRun(store, index, ['a'], false)));
      for (const index of [2, 3, 4]) {
        await recordRun(store, index, ['a']);
      }
      expect(await readCounts(store, 'a')).toEqual(expectedCounts(name === 'R2' ? 6 : 5));
    });
  },
);

describe('the days of a history in D1 (F50 task 1709)', () => {
  /** The month's uptime of check `a`, as the dashboard shows it. */
  const readUptime = async (store: IRunHistoryStore & IAlertClaimStore): Promise<number | null> => {
    const model = await new DashboardModelService().readModel(['d1'], () => store);
    expect(model.unavailable).toEqual([]);
    return model.checks[0]?.uptime.lastMonth ?? null;
  };

  it('keeps the days in the summary while the D1 table is missing and says so', async () => {
    const database = new SqliteD1Database(readOldD1Schema());
    const store = new D1RunHistoryStore(database);
    const old = { ...buildOldSummary(['a']), updatedAt: '2026-11-29T23:59:00.000Z' };
    await store.writeSummary(old, null);
    // The first run of the UTC day says it, and no other.
    expect(await recordRun(store, 0, ['a'])).toEqual([
      'Monitor/UpgradeStepNeeded The daily figures stay in the run history summary, and none is lost: this D1 database ' +
        'has no table for the daily files. Create it once with wrangler d1 execute <database> --remote --command ' +
        `"${d1DayTableSql}" where <database> is the database_name in wrangler.toml.`,
    ]);
    expect(await recordRun(store, 1, ['a'])).toEqual([]);
    const held = (await store.readSummary(specLocation)).summary?.checks[0]?.days;
    expect(held).toHaveLength(30);
    expect(held?.at(-1)).toMatchObject({ date: today, runs: 1442, failures: 5 });
    const uptime = await readUptime(store);
    expect(uptime).toBeCloseTo((30 * 1437) / (30 * 1440 + 2), 10);

    database.exec(d1DayTableSql);
    expect(await readUptime(store)).toBe(uptime);
    for (const index of [2, 3, 4]) {
      expect(await recordRun(store, index, ['a'])).toEqual([]);
    }
    expect(await readCounts(store, 'a')).toEqual(expectedCounts(5));
    expect((await store.readSummary(specLocation)).summary?.checks[0]?.days).toEqual([]);
  });

  it('keeps the calls of a run that moves days far under the 1,000 queries D1 allows', async () => {
    const database = new SqliteD1Database(d1Schema);
    const store = new D1RunHistoryStore(database);
    const names = Array.from({ length: 100 }, (_, index) => `check-${String(index)}`);
    await store.writeSummary(buildOldSummary(names), null);
    await recordRun(store, 0, []);
    const before = database.queries;
    await recordRun(store, 1, []);
    expect(database.queries - before).toBeLessThan(100);
  });
});

describe('the sizes of 100 checks (F50 task 1709)', () => {
  it('are 679 KB for the summary, which was 1.9 MB with 30 days, and 12 KB for a daily file', async () => {
    const names = Array.from({ length: 100 }, (_, index) => `check-${String(index)}`);
    const store = new D1RunHistoryStore(new SqliteD1Database(d1Schema));
    const old = buildOldSummary(names);
    await store.writeSummary(old, null);
    for (const index of [0, 1, 2]) {
      await recordRun(store, index, []);
    }
    const { summary } = await store.readSummary(specLocation);
    const { day } = await store.readDay(specLocation, today);
    if (summary === null || day === null) {
      throw new Error('the history is gone');
    }
    const toKilobytes = (text: string): number => Math.round(Buffer.byteLength(text) / 1000);
    expect([old, summary].map((value) => toKilobytes(toRunHistoryText(value)))).toEqual([
      1924, 679,
    ]);
    expect(toKilobytes(toCheckDayText(day))).toBe(12);
  });
});
