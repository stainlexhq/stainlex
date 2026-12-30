import { describe, expect, it } from 'vitest';

import { summaryDaysMovedPerRun } from '../constants/check-day.constant.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import type { ICheckDayFigures } from '../interfaces/i-check-day-figures.js';
import type { ICheckDayRead } from '../interfaces/i-check-day-read.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IRunHistoryDay } from '../interfaces/i-run-history-day.js';
import type { IRunHistorySummary } from '../interfaces/i-run-history-summary.js';
import { DashboardModelService } from './dashboard-model.service.js';
import { GlobalTimer } from './global.timer.js';
import { HtmlDashboardService } from './html-dashboard.service.js';
import { RunHistoryService } from './run-history.service.js';
import { RunHistorySummaryService } from './run-history-summary.service.js';
import { createRunHistoryProgress } from './run-write-progress.function.js';
import { SpecHost, VersionedHistoryStore } from './versioned-stores.spec-support.js';

const dayMs = 86_400_000;
const today = Date.UTC(2026, 11, 29);
const { passed, skipped } = MonitorCheckStatus;

const dateOf = (daysAgo: number): string =>
  new Date(today - daysAgo * dayMs).toISOString().slice(0, 10);

/** 16 latency counts, zero but for those given by index. */
const buckets = (counts: Record<number, number>): number[] =>
  Array.from({ length: 16 }, (_, index) => counts[index] ?? 0);

/** A day with 12 runs: 9 passed, 1 failed, 2 skipped; and a number of missed runs that names the day. */
const oldDay = (daysAgo: number): IRunHistoryDay => ({
  date: dateOf(daysAgo),
  runs: 12,
  failures: 1,
  missedRuns: daysAgo,
  latencyBuckets: buckets({ 3: 9, 6: 1 }),
});

const oldFigures = (daysAgo: number): ICheckDayFigures => ({
  passed: 9,
  failed: 1,
  skipped: 2,
  missed: daysAgo,
  latencyBuckets: buckets({ 3: 9, 6: 1 }),
});

/** A summary as stainlex 0.4 wrote it at 09:00 today: `days` days up to today, and a check that began today. */
const oldSummary = (days: number): IRunHistorySummary => ({
  schemaVersion: 1,
  location: 'default',
  updatedAt: `${dateOf(0)}T09:00:00.000Z`,
  checks: [
    {
      name: 'cards',
      recent: [{ startedAt: `${dateOf(0)}T09:00:00.000Z`, status: passed, durationMs: 100 }],
      days: Array.from({ length: days }, (_, index) => oldDay(days - 1 - index)),
      lastFailure: null,
      openClaim: null,
    },
    { name: 'new', recent: [], days: [oldDay(0)], lastFailure: null, openClaim: null },
  ],
});

/** Records run number `index` of today, whose two checks passed. */
async function recordRun(
  store: VersionedHistoryStore,
  index: number,
  keepDays = 30,
): Promise<string[]> {
  const startedAt = new Date(today + 10 * 3_600_000 + index * 60_000).toISOString();
  const check = (name: string, status: MonitorCheckStatus): IMonitorCheckResult => ({
    name,
    file: `monitors/${name}.monitor.yml`,
    status,
    attempts: 1,
    maxAttempts: 1,
    durationMs: 100,
    steps: [],
    recovered: false,
    missedRuns: 0,
    overlapSkipped: 0,
  });
  const diagnostics = await new RunHistoryService().record(
    {
      report: {
        schemaVersion: 1,
        label: 'nightly',
        startedAt,
        finishedAt: startedAt,
        isFailing: false,
        checks: [check('cards', passed), check('new', index % 2 === 0 ? passed : skipped)],
        notifications: [],
        diagnostics: [],
      },
      runId: `run-${index}`,
      location: 'default',
      deliveries: [],
      heartbeat: null,
    },
    {
      store,
      history: 'history',
      keepDays,
      failureDetailKept: 100,
      clock: { now: () => new Date(startedAt) },
      timer: new GlobalTimer(),
      redactionSet: { secrets: [] },
      progress: createRunHistoryProgress(),
    },
  );
  return diagnostics.map(({ code }) => code);
}

function storeWith(summary: IRunHistorySummary): VersionedHistoryStore {
  const store = new VersionedHistoryStore(new SpecHost());
  store.summary.replace(JSON.stringify(summary), null);
  return store;
}

/** What each daily file counts of `cards`, and what the summary still holds of it, by day. */
const daysOf = (store: VersionedHistoryStore): Array<[string, ICheckDayFigures | undefined]> =>
  store.dayValues.map(([date, { checks }]) => [date, checks.cards]);

/** The days of `cards` a finished move leaves, today's with `runs` passes more. */
const expectedDays = (days: number, runs: number): Array<[string, ICheckDayFigures]> =>
  Array.from({ length: days }, (_, index) => days - 1 - index).map((daysAgo) => {
    const figures = oldFigures(daysAgo);
    return [
      dateOf(daysAgo),
      daysAgo > 0
        ? figures
        : { ...figures, passed: 9 + runs, latencyBuckets: buckets({ 3: 9 + runs, 6: 1 }) },
    ];
  });

/** The dashboard's pages over a store. */
async function renderPages(store: VersionedHistoryStore): Promise<string[]> {
  const model = await new DashboardModelService().readModel(['history'], () => store);
  expect(model.unavailable).toEqual([]);
  return new HtmlDashboardService().render(model, true).map(({ text }) => text);
}

describe('SummaryDaysConversionService (F50 task 1709)', () => {
  it('no longer grows with the days kept', async () => {
    const sizeAfter = async (keepDays: number): Promise<number> => {
      const store = storeWith(oldSummary(keepDays));
      for (let run = 0; run <= keepDays / summaryDaysMovedPerRun; run += 1) {
        expect(await recordRun(store, run, keepDays)).toEqual([]);
      }
      expect(store.summaryValue?.checks.map(({ days }) => days)).toEqual([[], []]);
      expect(store.days.size).toBe(keepDays);
      const { recent: _recent, ...cards } = store.summaryValue?.checks[0] ?? { recent: [] };
      return JSON.stringify(cards).length;
    };
    expect(await sizeAfter(90)).toBe(await sizeAfter(10));
  });

  it('moves the old days once and loses none', async () => {
    const store = storeWith(oldSummary(30));
    const movedByRun: number[] = [];
    for (let run = 0; run < 5; run += 1) {
      expect(await recordRun(store, run)).toEqual([]);
      movedByRun.push(store.days.size);
    }
    expect(movedByRun).toEqual([11, 21, 30, 30, 30]);
    expect(daysOf(store)).toEqual(expectedDays(30, 5));
    expect(store.dayValues.at(-1)?.[1].checks.new).toMatchObject({ passed: 12, skipped: 4 });
    // One write a run, and one for each older day.
    expect(store.dayScript.writes).toHaveLength(5 + 29);
    expect(store.summaryValue?.daysUpdatedAt).toBeUndefined();
  });

  it.each(
    (['fail', 'loseAnswer'] as const).flatMap((behaviour) => [
      ...[0, 1, 2, 3, 4].map((write) => ({ behaviour, script: 'dayScript' as const, write })),
      { behaviour, script: 'summaryScript' as const, write: 0 },
    ]),
  )(
    'moves them once when a run stops at write $write of $script ($behaviour)',
    async ({ behaviour, script, write }) => {
      const store = storeWith(oldSummary(5));
      store[script].behaviours.push(...Array<'keep'>(write).fill('keep'), behaviour);
      await recordRun(store, 0);
      expect(await recordRun(store, 1)).toEqual([]);
      expect(await recordRun(store, 2)).toEqual([]);
      // Only a run whose own day was never stored is not counted.
      const isUncounted = behaviour === 'fail' && script === 'dayScript' && write === 0;
      expect(daysOf(store)).toEqual(expectedDays(5, isUncounted ? 2 : 3));
      expect(store.summaryValue?.checks.map(({ days }) => days)).toEqual([[], []]);
    },
  );

  it('shows the same uptime after the upgrade', async () => {
    const summaries = new RunHistorySummaryService();
    for (const keepDays of [7, 30, 45]) {
      const upgraded = storeWith(oldSummary(keepDays));
      let before: IRunHistorySummary | null = oldSummary(keepDays);
      expect(await renderPages(upgraded)).toEqual(await renderPages(storeWith(before)));
      // The first runs move days, the last ones have none left to move.
      for (let run = 0; run < 6; run += 1) {
        await recordRun(upgraded, run, keepDays);
        const record = upgraded.records.get(`run-${run}`);
        if (record === undefined) {
          throw new Error('the run left no record');
        }
        before = summaries.foldRecordIntoSummary(before, record, keepDays);
        expect(await renderPages(upgraded), `${keepDays} days, run ${run}`).toEqual(
          await renderPages(storeWith(before)),
        );
      }
    }
  });

  it('counts the runs of an older stainlex that wrote in between, and leaves it a summary it reads', async () => {
    const store = storeWith(oldSummary(3));
    await recordRun(store, 0);
    const moved = store.summaryValue;
    expect(moved?.checks.every(({ days }) => Array.isArray(days) && days.length === 0)).toBe(true);
    expect(moved?.schemaVersion).toBe(1);
    // What stainlex 0.4 does with it: it counts its run in the summary's days, and knows no newer key.
    const record = store.records.get('run-0');
    if (moved === null || record === undefined) {
      throw new Error('nothing was written');
    }
    const { keepDays: _keepDays, ...byOlder } =
      new RunHistorySummaryService().foldRecordIntoSummary(
        moved,
        { ...record, runId: 'older', finishedAt: `${dateOf(0)}T10:30:00.000Z` },
        30,
      );
    store.summary.replace(JSON.stringify(byOlder), store.summary.revision);
    expect(await recordRun(store, 60)).toEqual([]);
    expect(daysOf(store)).toEqual(expectedDays(3, 3));
  });

  it('leaves the days in the summary when their file cannot be read, and moves them later', async () => {
    const store = storeWith(oldSummary(3));
    const readDay = store.readDay.bind(store);
    store.readDay = async (location, date): Promise<ICheckDayRead> =>
      date === dateOf(1)
        ? { date, day: null, problem: 'denied', revision: null, isAccessFailure: true }
        : readDay(location, date);
    expect(await recordRun(store, 0)).toEqual(['Monitor/HistoryUnreadable']);
    expect(store.summaryValue?.checks[0]?.days).toEqual([oldDay(1)]);
    expect(store.summaryValue?.daysUpdatedAt).toBe(oldSummary(3).updatedAt);
    store.readDay = readDay;
    expect(await recordRun(store, 1)).toEqual([]);
    expect(daysOf(store)).toEqual(expectedDays(3, 2));
  });
});
