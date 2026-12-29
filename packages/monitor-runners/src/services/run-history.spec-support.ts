import {
  MonitorCheckStatus,
  StatusFeedState,
  type IMonitorCheckResult,
  type IRunFailureDetail,
  type IRunHistoryCheckSummary,
  type IRunHistoryRecord,
  type IRunHistorySummary,
  type IStatusFeed,
} from '@stainlex/monitor';

/** The location every history spec runs at. */
export const specLocation = 'eu-west';

/**
 * @param startedAt - when the run started, ISO 8601 UTC.
 * @param runId - the run's id.
 * @returns a passing run record with no checks.
 */
export function buildRecord(startedAt: string, runId: string): IRunHistoryRecord {
  return {
    schemaVersion: 1,
    runId,
    location: specLocation,
    label: 'nightly',
    startedAt,
    finishedAt: startedAt,
    isFailing: false,
    deliveries: [],
    heartbeat: null,
    diagnosticCodes: [],
    checks: [],
  };
}

/**
 * @param name - the failed check's name.
 * @param startedAt - when the run started, ISO 8601 UTC.
 * @param runId - the run's id.
 * @returns a failure detail of that check.
 */
export function buildDetail(name: string, startedAt: string, runId: string): IRunFailureDetail {
  const check: IMonitorCheckResult = {
    name,
    file: `monitors/${name}.monitor.yml`,
    status: MonitorCheckStatus.failed,
    attempts: 1,
    maxAttempts: 1,
    durationMs: 10,
    steps: [],
    recovered: false,
    missedRuns: 0,
    overlapSkipped: 0,
  };
  return { runId, location: specLocation, startedAt, check };
}

/**
 * @param name - the check's name.
 * @param keepDays - how many days the check holds.
 * @returns a check summary whose every count is at its widest, the worst case a row can be.
 */
export function buildCheckSummary(name: string, keepDays: number): IRunHistoryCheckSummary {
  return {
    name,
    recent: Array.from({ length: 50 }, () => ({
      startedAt: '2026-12-18T23:59:00.000Z',
      status: MonitorCheckStatus.passed,
      durationMs: 262_145,
    })),
    days: Array.from({ length: keepDays }, () => ({
      date: '2026-12-18',
      runs: 1440,
      failures: 1440,
      missedRuns: 1440,
      latencyBuckets: Array.from({ length: 16 }, () => 1440),
    })),
    lastFailure: {
      startedAt: '2026-12-18T23:59:00.000Z',
      runId: 'r'.repeat(26),
      summary: 'x'.repeat(300),
    },
    openClaim: null,
  };
}

/**
 * @param checkNames - the names of the checks, which the summary sorts.
 * @param keepDays - how many days each check holds.
 * @returns a summary of the location with those checks.
 */
export function buildSummary(checkNames: string[], keepDays = 1): IRunHistorySummary {
  return {
    schemaVersion: 1,
    location: specLocation,
    updatedAt: '2026-12-18T10:00:01.000Z',
    checks: [...checkNames].sort().map((name) => buildCheckSummary(name, keepDays)),
  };
}

/**
 * @param name - the check's name.
 * @param keepDays - how many days the check holds.
 * @returns a check summary as a busy production check leaves it: a pass a minute, a few failures, usual latencies.
 */
export function buildRealisticCheckSummary(
  name: string,
  keepDays: number,
): IRunHistoryCheckSummary {
  return {
    name,
    recent: Array.from({ length: 50 }, (_unused, index) => ({
      startedAt: `2026-12-18T23:${String(10 + index).padStart(2, '0')}:00.000Z`,
      status: MonitorCheckStatus.passed,
      durationMs: 120 + index,
    })),
    days: Array.from({ length: keepDays }, (_unused, index) => ({
      date: `2026-11-${String(index + 1).padStart(2, '0')}`,
      runs: 1440,
      failures: 3,
      missedRuns: 0,
      latencyBuckets: [0, 0, 0, 0, 0, 0, 1190, 247, 3, 0, 0, 0, 0, 0, 0, 0],
    })),
    lastFailure: {
      startedAt: '2026-12-17T03:12:00.000Z',
      runId: 'r'.repeat(26),
      summary: 'status: expected 200, got 503',
    },
    openClaim: null,
  };
}

/**
 * @param runId - the id of the run that wrote it.
 * @returns a status feed of the location with one failing check and its outage.
 */
export function buildFeed(runId: string): IStatusFeed {
  const startedAt = '2026-12-29T10:00:00.000Z';
  return {
    schemaVersion: 1,
    location: specLocation,
    runId,
    writtenAt: startedAt,
    isRunFinished: true,
    minFailingLocations: 1,
    hosts: ['api.example.com'],
    checks: {
      cards: {
        state: StatusFeedState.failing,
        since: startedAt,
        runsInState: 1,
        lastRunAt: startedAt,
        intervalMs: 60_000,
        recent: 'ppf',
      },
    },
    outages: [{ check: 'cards', startedAt, endedAt: null, failedRuns: 1, isSlowOnly: false }],
  };
}
