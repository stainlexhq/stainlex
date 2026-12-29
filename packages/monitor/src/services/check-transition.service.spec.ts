import { describe, expect, it } from 'vitest';

import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorCheckState } from '../interfaces/i-monitor-check-state.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { ITransitionInput } from '../interfaces/i-transition-input.js';
import { CheckTransitionService } from './check-transition.service.js';

const minuteMs = 60_000;
const lastRunAt = '2026-12-10T09:00:00.000Z';
const service = new CheckTransitionService();

function result(name: string, status: MonitorCheckStatus): IMonitorCheckResult {
  return {
    name,
    file: `${name}.monitor.yml`,
    status,
    attempts: 1,
    maxAttempts: 1,
    durationMs: 1,
    steps: [],
    recovered: false,
    missedRuns: 0,
    overlapSkipped: 0,
  };
}

function entry(name: string, overrides: Partial<IMonitorCheckState> = {}): IMonitorCheckState {
  return {
    name,
    lastRunAt,
    lastStatus: MonitorCheckStatus.passed,
    consecutiveFailures: 0,
    failingSince: null,
    scheduleIntervalMs: 5 * minuteMs,
    ...overrides,
  };
}

function input(
  checks: IMonitorCheckState[],
  gapMs: number,
  overrides: Partial<ITransitionInput> = {},
): ITransitionInput {
  const previous: IMonitorState = { schemaVersion: 1, checks };
  return {
    previous,
    results: checks.map((check) => result(check.name, MonitorCheckStatus.passed)),
    now: new Date(new Date(lastRunAt).getTime() + gapMs),
    runnerIntervalMs: null,
    intervals: checks.map((check) => ({ checkName: check.name, intervalMs: 5 * minuteMs })),
    ...overrides,
  };
}

describe('CheckTransitionService (F48, task 937)', () => {
  it('reports missed runs when the gap exceeds twice the interval', () => {
    const [transition] = service.computeTransitions(input([entry('a')], 21 * minuteMs));
    expect(transition).toMatchObject({
      checkName: 'a',
      missedRuns: 3,
      gapMs: 21 * minuteMs,
      intervalMs: 5 * minuteMs,
    });
    expect(transition?.lastRunAt?.toISOString()).toBe(lastRunAt);
  });

  it('reports none at 1.9 times', () => {
    expect(service.computeTransitions(input([entry('a')], 9.5 * minuteMs))).toEqual([]);
    expect(service.computeTransitions(input([entry('a')], 10 * minuteMs))).toEqual([]);
  });

  it('uses the runner interval when it is larger than the check interval', () => {
    const withRunner = input([entry('a')], 21 * minuteMs, { runnerIntervalMs: 15 * minuteMs });
    expect(service.computeTransitions(withRunner)).toEqual([]);
    const [transition] = service.computeTransitions(
      input([entry('a')], 31 * minuteMs, { runnerIntervalMs: 15 * minuteMs }),
    );
    expect(transition).toMatchObject({ missedRuns: 1, intervalMs: 15 * minuteMs });
  });

  it('never reports missed runs for a check with no schedule', () => {
    expect(
      service.computeTransitions(input([entry('a')], 999 * minuteMs, { intervals: [] })),
    ).toEqual([]);
  });

  it('marks recovered after a failure', () => {
    const failing = entry('a', {
      lastStatus: MonitorCheckStatus.failed,
      consecutiveFailures: 3,
      failingSince: '2026-12-10T08:50:00.000Z',
    });
    const [transition] = service.computeTransitions(input([failing], minuteMs));
    expect(transition).toMatchObject({ isRecovered: true, failedRuns: 3, missedRuns: 0 });
    expect(transition?.failingSince?.toISOString()).toBe('2026-12-10T08:50:00.000Z');
  });

  it('gives one failed transition with failingSince on the first failure', () => {
    const failed = input([entry('b')], minuteMs, {
      results: [result('a', MonitorCheckStatus.skipped), result('b', MonitorCheckStatus.failed)],
    });
    const quiet = { isRecovered: false, isNewlyFailing: true, failedRuns: 0, missedRuns: 0 };
    expect(service.computeTransitions(failed)).toEqual([
      // `a` has no state entry: its first run ever failed.
      {
        ...quiet,
        checkName: 'a',
        failingSince: failed.now,
        lastRunAt: null,
        gapMs: null,
        intervalMs: null,
      },
      {
        ...quiet,
        checkName: 'b',
        failingSince: failed.now,
        lastRunAt: new Date(lastRunAt),
        gapMs: minuteMs,
        intervalMs: 5 * minuteMs,
      },
    ]);
    const next = service.toNextState(failed.previous, failed.results, failed.now);
    expect(next.checks.map(({ failingSince }) => failingSince)).toEqual([
      failed.now.toISOString(),
      failed.now.toISOString(),
    ]);
  });

  it('gives none on the second failure', () => {
    const failing = entry('a', {
      lastStatus: MonitorCheckStatus.failed,
      consecutiveFailures: 1,
      failingSince: lastRunAt,
    });
    const results = [result('a', MonitorCheckStatus.failed)];
    expect(service.computeTransitions(input([failing], minuteMs, { results }))).toEqual([]);
    const [missed] = service.computeTransitions(input([failing], 21 * minuteMs, { results }));
    expect(missed).toMatchObject({ isNewlyFailing: false, failingSince: null, missedRuns: 3 });
  });

  it('counts failures and keeps failingSince while a check keeps failing', () => {
    const failing = entry('a', {
      lastStatus: MonitorCheckStatus.failed,
      consecutiveFailures: 1,
      failingSince: '2026-12-10T08:50:00.000Z',
    });
    const now = new Date('2026-12-10T09:05:00.000Z');
    const next = service.toNextState(
      { schemaVersion: 1, checks: [failing] },
      [result('a', MonitorCheckStatus.failed)],
      now,
    );
    expect(next.checks[0]).toMatchObject({
      consecutiveFailures: 2,
      failingSince: '2026-12-10T08:50:00.000Z',
      lastRunAt: now.toISOString(),
    });
    const healed = service.toNextState(next, [result('a', MonitorCheckStatus.passed)], now);
    expect(healed.checks[0]).toMatchObject({ consecutiveFailures: 0, failingSince: null });
  });

  it('sorts checks by name and keeps checks that did not run', () => {
    const now = new Date(lastRunAt);
    const next = service.toNextState(
      { schemaVersion: 1, checks: [entry('m')] },
      [result('z', MonitorCheckStatus.passed), result('b', MonitorCheckStatus.failed)],
      now,
      [{ checkName: 'b', intervalMs: minuteMs }],
    );
    expect(next.checks.map((check) => check.name)).toEqual(['b', 'm', 'z']);
    expect(next.checks[0]).toMatchObject({ failingSince: lastRunAt, scheduleIntervalMs: minuteMs });
    expect(next.checks[2]?.scheduleIntervalMs).toBeNull();
  });
});
