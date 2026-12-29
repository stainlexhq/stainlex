import { describe, expect, it } from 'vitest';

import { outagesKept } from '../constants/outage-log.constant.js';
import { AssertionSource } from '../enums/assertion-source.enum.js';
import { ComparisonOperator } from '../enums/comparison-operator.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorFailureKind } from '../enums/monitor-failure-kind.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { IMonitorAssertionConfig } from '../interfaces/i-monitor-assertion-config.js';
import type { IMonitorAssertionResult } from '../interfaces/i-monitor-assertion-result.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorCheckState } from '../interfaces/i-monitor-check-state.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { IMonitorStepFailure } from '../interfaces/i-monitor-step-failure.js';
import type { IOutageRecord } from '../interfaces/i-outage-record.js';
import { AjvCompilingValidatorSource } from './ajv-compiling.validator-source.js';
import { AssertionEvaluatorService } from './assertion-evaluator.service.js';
import { CheckTransitionService } from './check-transition.service.js';
import {
  emptyMonitorState,
  parseMonitorStateText,
  toMonitorStateText,
} from './monitor-state-text.function.js';
import { OutageLogService } from './outage-log.service.js';

const service = new OutageLogService();
const transitions = new CheckTransitionService();

/** The assertion's real result against a 200 that took 900 ms, so the texts are the evaluator's own. */
function assess(assertion: IMonitorAssertionConfig): IMonitorAssertionResult {
  return new AssertionEvaluatorService().evaluate(
    assertion,
    { status: 200, headers: {}, body: new Uint8Array(), timeMs: 900, failure: null },
    {
      builtIns: {},
      environmentVariables: {},
      checkVariables: {},
      extracted: {},
      environment: {},
    },
    { secrets: [] },
  );
}

const tooSlow = assess({
  source: AssertionSource.responseTime,
  is: ComparisonOperator.lessThan,
  value: 800,
});
const wrongStatus = assess({
  source: AssertionSource.status,
  is: ComparisonOperator.equals,
  value: 201,
});
const rightStatus = assess({
  source: AssertionSource.status,
  is: ComparisonOperator.equals,
  value: 200,
});

function result(
  status: MonitorCheckStatus,
  assertions: IMonitorAssertionResult[] = [],
  failure: IMonitorStepFailure | null = null,
  name = 'a',
): IMonitorCheckResult {
  const isFailed = status === MonitorCheckStatus.failed;
  return {
    name,
    file: `${name}.monitor.yml`,
    status,
    attempts: 1,
    maxAttempts: 1,
    durationMs: 1,
    steps: [
      {
        index: 1,
        label: 'GET /',
        status: isFailed ? MonitorStepStatus.failed : MonitorStepStatus.passed,
        failure,
        request: null,
        response: null,
        assertions,
        extracted: [],
        logLines: [],
        scriptsRun: 0,
        scriptsPassed: 0,
      },
    ],
    recovered: false,
    missedRuns: 0,
    overlapSkipped: 0,
  };
}

const passed = result(MonitorCheckStatus.passed, [rightStatus]);
const skipped = result(MonitorCheckStatus.skipped);
const slow = result(MonitorCheckStatus.failed, [rightStatus, tooSlow]);
const failed = result(MonitorCheckStatus.failed, [wrongStatus]);

/** The start of the run that many minutes after 09:00. */
function minute(count: number): string {
  return new Date(Date.UTC(2026, 11, 10, 9, count)).toISOString();
}

/** Folds one run into the state, as a run does: transitions, next state, then the log. */
function run(
  previous: IMonitorState,
  results: readonly IMonitorCheckResult[],
  startedAt: string,
): IMonitorState {
  const input = {
    previous,
    results,
    now: new Date(startedAt),
    runnerIntervalMs: null,
    intervals: [],
  };
  return service.recordOutages(
    transitions.toNextState(previous, results, input.now),
    input,
    transitions.computeTransitions(input),
  );
}

/** Runs check `a` once a minute from 09:00 and gives its outages. */
function outagesAfter(
  results: readonly IMonitorCheckResult[],
  start = emptyMonitorState(),
): IOutageRecord[] | undefined {
  return results.reduce((state, each, index) => run(state, [each], minute(index)), start).checks[0]
    ?.outages;
}

function entry(name: string, overrides: Partial<IMonitorCheckState> = {}): IMonitorCheckState {
  return {
    name,
    lastRunAt: minute(0),
    lastStatus: MonitorCheckStatus.passed,
    consecutiveFailures: 0,
    failingSince: null,
    scheduleIntervalMs: 60_000,
    ...overrides,
  };
}

function ended(startedAt: string): IOutageRecord {
  return { startedAt, endedAt: startedAt, failedRuns: 1, isSlowOnly: false };
}

/** A check still failing in an outage older than every other one here. */
const longFailing = entry('long', {
  lastStatus: MonitorCheckStatus.failed,
  consecutiveFailures: 9,
  failingSince: '2026-12-01T00:00:00.000Z',
  outages: [
    { startedAt: '2026-12-01T00:00:00.000Z', endedAt: null, failedRuns: 9, isSlowOnly: false },
  ],
});

describe('OutageLogService (F50, task 1703)', () => {
  it('keeps the start, end and failed runs of an outage after recovery', () => {
    expect(outagesAfter([passed, failed, failed, failed, passed, passed])).toEqual([
      { startedAt: minute(1), endedAt: minute(4), failedRuns: 3, isSlowOnly: false },
    ]);
  });

  it('keeps an outage open while it lasts, and a later one apart from it', () => {
    expect(outagesAfter([failed, passed, failed, failed])).toEqual([
      { startedAt: minute(0), endedAt: minute(1), failedRuns: 1, isSlowOnly: false },
      { startedAt: minute(2), endedAt: null, failedRuns: 2, isSlowOnly: false },
    ]);
  });

  it('keeps the newest 500 outages', () => {
    const old = Array.from({ length: outagesKept }, (_, index) => ended(minute(index)));
    const previous: IMonitorState = {
      schemaVersion: 1,
      checks: [
        entry('a'),
        entry('b', { outages: old }),
        entry('c', { outages: [ended('2026-12-09T00:00:00.000Z')] }),
      ],
    };
    const next = run(previous, [failed], minute(outagesKept));
    expect(next.checks.map(({ outages }) => outages?.length)).toEqual([1, 499, undefined]);
    expect(next.checks[1]?.outages).toEqual(old.slice(1));
    expect(next.checks[2]).toEqual(entry('c'));
  });

  it('drops an ended outage before one that lasts, however old', () => {
    const previous: IMonitorState = {
      schemaVersion: 1,
      checks: [
        entry('b', {
          outages: Array.from({ length: outagesKept }, (_, index) => ended(minute(index))),
        }),
        longFailing,
      ],
    };
    const next = run(previous, [], minute(outagesKept));
    expect(next.checks.map(({ outages }) => outages?.length)).toEqual([499, 1]);
  });

  it('reads a state file from before M22', () => {
    const validate = new AjvCompilingValidatorSource().state();
    const before: IMonitorState = {
      schemaVersion: 1,
      checks: [
        entry('a', {
          lastStatus: MonitorCheckStatus.failed,
          consecutiveFailures: 3,
          failingSince: '2026-12-10T08:57:00.000Z',
        }),
      ],
    };
    const text = toMonitorStateText(before);
    expect(text).not.toContain('outages');
    const read = parseMonitorStateText(text, validate);
    expect(read).toEqual({ state: before, problem: null, revision: null });
    // The failure it was in when stainlex was upgraded keeps its start and its count.
    const next = run(read.state, [failed], minute(1));
    expect(next.checks[0]?.outages).toEqual([
      {
        startedAt: '2026-12-10T08:57:00.000Z',
        endedAt: null,
        failedRuns: 4,
        isSlowOnly: false,
      },
    ]);
    expect(parseMonitorStateText(toMonitorStateText(next), validate).state).toEqual(next);
  });

  it('calls a run slow when only response-time assertions failed', () => {
    expect(service.isSlowRun(slow)).toBe(true);
    expect(outagesAfter([slow, slow])).toMatchObject([{ failedRuns: 2, isSlowOnly: true }]);
    expect(service.isSlowRun(failed)).toBe(false);
    expect(service.isSlowRun(passed)).toBe(false);
    expect(service.isSlowRun(skipped)).toBe(false);
    expect(service.isSlowRun(result(MonitorCheckStatus.failed, [tooSlow, wrongStatus]))).toBe(
      false,
    );
    const noAnswer = { kind: MonitorFailureKind.timeout, reason: 'no response in 30000 ms' };
    expect(service.isSlowRun(result(MonitorCheckStatus.failed, [], noAnswer))).toBe(false);
    expect(service.isSlowRun(result(MonitorCheckStatus.failed, [tooSlow], noAnswer))).toBe(false);
    // A script's own assertion that only sounds like one about the response time.
    const scripted = { ...tooSlow, description: 'responseTime: expected 900 to be below 800' };
    expect(service.isSlowRun(result(MonitorCheckStatus.failed, [scripted]))).toBe(false);
  });

  it('is no longer slow only after one real failure', () => {
    expect(outagesAfter([slow, failed, slow, passed])).toEqual([
      { startedAt: minute(0), endedAt: minute(3), failedRuns: 3, isSlowOnly: false },
    ]);
  });

  it('leaves a skipped run out: it opens, ends and counts nothing', () => {
    expect(outagesAfter([skipped, skipped, passed])).toBeUndefined();
    expect(outagesAfter([skipped, slow, skipped, slow, passed])).toEqual([
      { startedAt: minute(1), endedAt: minute(4), failedRuns: 2, isSlowOnly: true },
    ]);
  });

  it('ends the outage of a failure a killed run stored and never told, when the check passes (F50 task 1705)', () => {
    const untold = run({ schemaVersion: 1, checks: [] }, [failed], minute(0));
    const held = transitions.holdUntold(untold, { schemaVersion: 1, checks: [] }, [
      ...transitions.computeTransitions({
        previous: { schemaVersion: 1, checks: [] },
        results: [failed],
        now: new Date(minute(0)),
        runnerIntervalMs: null,
        intervals: [],
      }),
    ]);
    const next = run(held, [passed], minute(1));
    expect(next.checks[0]?.outages).toEqual([
      { startedAt: minute(0), endedAt: minute(1), failedRuns: 1, isSlowOnly: false },
    ]);
  });

  it('keeps the outages of a check that did not run', () => {
    const next = run({ schemaVersion: 1, checks: [longFailing] }, [passed], minute(1));
    expect(next.checks.find(({ name }) => name === 'long')).toEqual(longFailing);
  });

  it('fits 100 checks and 500 outages in a tenth of the 2,000,000 bytes of a D1 row', () => {
    const checks = Array.from({ length: 100 }, (_, index) =>
      entry(`checkout-api-${String(index).padStart(3, '0')}`, {
        lastStatus: MonitorCheckStatus.failed,
        consecutiveFailures: 100_000,
        failingSince: minute(0),
        outages: Array.from({ length: outagesKept / 100 }, (__, count) => ({
          startedAt: minute(count),
          endedAt: minute(count + 1),
          failedRuns: 100_000,
          isSlowOnly: false,
        })),
      }),
    );
    const bytes = Buffer.byteLength(toMonitorStateText({ schemaVersion: 1, checks }));
    expect(bytes).toBeGreaterThan(100_000);
    expect(bytes).toBeLessThan(200_000);
  });
});
