import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { IClock } from '@stainlex/writer-kit';
import { afterEach, describe, expect, it } from 'vitest';

import { historyLatencyBucketBoundsMs } from '../constants/run-history.constant.js';
import { HeartbeatStatus } from '../enums/heartbeat-status.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorFailureKind } from '../enums/monitor-failure-kind.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { IHeartbeatResult } from '../interfaces/i-heartbeat-result.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { IMonitorStateWriteOutcome } from '../interfaces/i-monitor-state-write-outcome.js';
import type { IRunHistoryScope } from '../interfaces/i-run-history-scope.js';
import type { IRunHistorySource } from '../interfaces/i-run-history-source.js';
import type { IRunHistorySummary } from '../interfaces/i-run-history-summary.js';
import type { IRunHistorySummaryRead } from '../interfaces/i-run-history-summary-read.js';
import type { IRunHistoryStore } from '../ports/run-history-store.port.js';
import { SecretSentinelScanner } from '../test-support/secret-sentinel.spec-support.js';
import { FileRunHistoryStore } from './file.run-history-store.js';
import { GlobalTimer } from './global.timer.js';
import { RunHistoryService } from './run-history.service.js';
import { RunHistorySummaryService } from './run-history-summary.service.js';

const directories: string[] = [];
const sentinels = new SecretSentinelScanner(1);
const [secret = ''] = sentinels.values;
const redactionSet = { secrets: [{ name: 'API_KEY', value: secret }] };
const excerpt = '{"token":"response-excerpt-marker"}';

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function historyDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'monitor-history-'));
  directories.push(directory);
  return directory;
}

function listFiles(directory: string): string[] {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}

/** A failed check whose step holds a redacted request, a response excerpt and a failed assertion. */
const failedCheck: IMonitorCheckResult = {
  name: 'cards',
  file: 'monitors/cards.monitor.yml',
  status: MonitorCheckStatus.failed,
  attempts: 2,
  maxAttempts: 2,
  durationMs: 840,
  steps: [
    {
      index: 1,
      label: 'GET /cards?key={{env.API_KEY}}',
      status: MonitorStepStatus.failed,
      failure: null,
      request: { method: 'GET', url: 'https://api.example.test/cards?key={{env.API_KEY}}' },
      response: { status: 500, timeMs: 400, sizeBytes: 35, excerpt },
      assertions: [
        {
          description: 'status',
          status: MonitorStepStatus.failed,
          expected: '200',
          actual: '500',
        },
      ],
      extracted: [],
      logLines: [],
      scriptsRun: 0,
      scriptsPassed: 0,
    },
  ],
  recovered: false,
  missedRuns: 1,
  overlapSkipped: 0,
};

/** A failed check whose excerpt, URL, assertion value and log line hold the raw sentinel secret. */
const leakyCheck: IMonitorCheckResult = {
  ...failedCheck,
  steps: failedCheck.steps.map((step) => ({
    ...step,
    label: `GET /cards ${secret}`,
    request: { method: 'GET', url: `https://api.example.test/cards?key=${secret}` },
    response: { status: 500, timeMs: 400, sizeBytes: 35, excerpt: `{"token":"${secret}"}` },
    assertions: [
      { description: 'status', status: MonitorStepStatus.failed, expected: '200', actual: secret },
    ],
    logLines: [`Authorization: Bearer ${secret}`],
  })),
};

const heartbeat: IHeartbeatResult = {
  status: HeartbeatStatus.failed,
  url: '{{env.HEARTBEAT_URL}}',
  reason: null,
};

const passedCheck: IMonitorCheckResult = {
  ...failedCheck,
  name: 'accounts',
  status: MonitorCheckStatus.passed,
  attempts: 1,
  durationMs: 120,
  missedRuns: 0,
  steps: [],
};

function report(startedAt: string, checks: IMonitorCheckResult[]): IMonitorRunReport {
  return {
    schemaVersion: 1,
    label: 'nightly {{env.API_KEY}}',
    startedAt,
    finishedAt: startedAt.replace('.000Z', '.900Z'),
    isFailing: checks.some((check) => check.status === MonitorCheckStatus.failed),
    checks,
    notifications: [],
    diagnostics: [],
  };
}

/** A file store whose summary always changed since it was read; its problem holds the sentinel. */
class ConflictingSummaryStore extends FileRunHistoryStore {
  override writeSummary(): Promise<IMonitorStateWriteOutcome> {
    return Promise.resolve({
      isWritten: false,
      problem: `etag ${secret} changed`,
      isConflict: true,
    });
  }
}

/** A file store whose record write rejects. */
class ThrowingRecordStore extends FileRunHistoryStore {
  override writeRecord(): Promise<IMonitorStateWriteOutcome> {
    return Promise.reject(new Error('disk gone'));
  }
}

/** A file store that refuses the record and must then not be asked for the summary. */
class RefusingRecordStore extends FileRunHistoryStore {
  override writeRecord(): Promise<IMonitorStateWriteOutcome> {
    return Promise.resolve({ isWritten: false, problem: 'denied', isConflict: false });
  }

  override readSummary(): Promise<IRunHistorySummaryRead> {
    return Promise.reject(new Error('the summary must not be read'));
  }
}

function source(runReport: IMonitorRunReport, runId: string): IRunHistorySource {
  return { report: runReport, runId, location: 'eu-west', deliveries: [], heartbeat: null };
}

/** A clock fixed at `iso`. */
function clockAt(iso: string): IClock {
  return { now: () => new Date(iso) };
}

function scope(store: IRunHistoryStore, today = '2026-12-18T12:00:00.000Z'): IRunHistoryScope {
  return {
    store,
    history: 'history-dir',
    keepDays: 30,
    failureDetailKept: 100,
    clock: clockAt(today),
    timer: new GlobalTimer(),
    redactionSet,
  };
}

/** A file store that counts the prunes it is asked for, and fails them when told to. */
class PruneCountingStore extends FileRunHistoryStore {
  readonly prunes: Array<[string, string, number, string]> = [];

  isFailing = false;

  override async prune(
    location: string,
    before: string,
    kept: number,
    daysBefore: string,
  ): Promise<void> {
    this.prunes.push([location, before, kept, daysBefore]);
    if (this.isFailing) {
      throw new Error(`prune refused ${secret}`);
    }
    await super.prune(location, before, kept, daysBefore);
  }
}

describe('RunHistoryService (F48 M17, task 1210)', () => {
  it('folds 1,440 runs into a summary of the newest 50 results and one day', () => {
    const history = new RunHistoryService();
    const summaries = new RunHistorySummaryService();
    let summary: IRunHistorySummary | null = null;
    for (let minute = 0; minute < 1440; minute += 1) {
      const startedAt = new Date(Date.UTC(2026, 11, 18, 0, minute)).toISOString();
      const check =
        minute % 10 === 0 ? failedCheck : { ...failedCheck, status: MonitorCheckStatus.passed };
      const record = history.mapToRecord(
        source(report(startedAt, [check]), `run${minute}`),
        redactionSet,
      );
      summary = summaries.foldRecordIntoSummary(summary, record, 30);
    }
    const [cards] = summary?.checks ?? [];
    expect(summary?.updatedAt).toBe('2026-12-18T23:59:00.900Z');
    expect(cards?.recent).toHaveLength(50);
    expect(cards?.recent.at(-1)?.startedAt).toBe('2026-12-18T23:59:00.000Z');
    expect(cards?.days).toEqual([
      {
        date: '2026-12-18',
        runs: 1440,
        failures: 144,
        missedRuns: 1440,
        latencyBuckets: [0, 0, 0, 0, 0, 0, 1440, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      },
    ]);
    expect(cards?.lastFailure).toEqual({
      startedAt: '2026-12-18T23:50:00.000Z',
      runId: 'run1430',
      summary: 'status: expected 200, got 500',
    });
  });

  it('keeps only keepDays days and the checks a run did not select', () => {
    const history = new RunHistoryService();
    const summaries = new RunHistorySummaryService();
    const days = ['2026-12-01', '2026-12-02', '2026-12-03'];
    const summary = days.reduce<IRunHistorySummary | null>(
      (folded, day) =>
        summaries.foldRecordIntoSummary(
          folded,
          history.mapToRecord(
            source(report(`${day}T00:00:00.000Z`, [failedCheck]), day),
            redactionSet,
          ),
          2,
        ),
      summaries.foldRecordIntoSummary(
        null,
        history.mapToRecord(
          source(report('2026-11-30T00:00:00.000Z', [passedCheck]), 'first'),
          redactionSet,
        ),
        2,
      ),
    );
    expect(summary?.checks.map((check) => check.name)).toEqual(['accounts', 'cards']);
    expect(summary?.checks[1]?.days.map((day) => day.date)).toEqual(['2026-12-02', '2026-12-03']);
  });

  it('reads p95 from the latency buckets', () => {
    const summaries = new RunHistorySummaryService();
    const buckets = Array.from({ length: historyLatencyBucketBoundsMs.length + 1 }, () => 0);
    buckets[3] = 90;
    buckets[6] = 9;
    buckets[15] = 1;
    expect(summaries.readLatencyPercentile(buckets, 0.5)).toBe(128);
    expect(summaries.readLatencyPercentile(buckets, 0.95)).toBe(1024);
    expect(summaries.readLatencyPercentile(buckets, 1)).toBe(Number.POSITIVE_INFINITY);
    expect(
      summaries.readLatencyPercentile(
        buckets.map(() => 0),
        0.95,
      ),
    ).toBeNull();
  });

  it('keeps no response excerpt in a record', () => {
    const history = new RunHistoryService();
    const runSource = source(report('2026-12-18T10:00:00.000Z', [failedCheck, passedCheck]), 'r1');
    const record = history.mapToRecord(runSource, redactionSet);
    expect(JSON.stringify(record)).not.toContain('response-excerpt-marker');
    expect(record.checks.map((check) => check.name)).toEqual(['accounts', 'cards']);
    expect(record.checks[1]?.failure).toEqual({
      stepIndex: 1,
      stepLabel: 'GET /cards?key={{env.API_KEY}}',
      summary: 'status: expected 200, got 500',
    });
    expect(
      history.mapToFailureDetails(runSource, redactionSet).map((detail) => detail.check.name),
    ).toEqual(['cards']);
  });

  it('copies the check file, description, schedule and alert names into the record, redacted (ruling R35)', () => {
    const history = new RunHistoryService();
    const described: IMonitorCheckResult = {
      ...passedCheck,
      description: 'Accounts {{env.API_KEY}}',
      schedule: 'every 5m',
      alerts: ['oncall', 'team-slack'],
    };
    const record = history.mapToRecord(
      source(report('2026-12-18T10:00:00.000Z', [described, failedCheck]), 'r1'),
      redactionSet,
    );
    expect(record.checks[0]).toMatchObject({
      file: passedCheck.file,
      description: 'Accounts {{env.API_KEY}}',
      schedule: 'every 5m',
      alerts: ['oncall', 'team-slack'],
    });
    expect(JSON.stringify(record)).not.toContain(secret);
    expect(record.checks[1]).not.toHaveProperty('description');
    expect(record.checks[1]).not.toHaveProperty('schedule');
    expect(record.checks[1]).not.toHaveProperty('alerts');
  });

  it('cuts a long failure summary to 300 characters', () => {
    const longFailure: IMonitorCheckResult = {
      ...failedCheck,
      steps: failedCheck.steps.map((step) => ({
        ...step,
        failure: { kind: MonitorFailureKind.network, reason: 'x'.repeat(400) },
      })),
    };
    const record = new RunHistoryService().mapToRecord(
      source(report('2026-12-18T10:00:00.000Z', [longFailure]), 'r1'),
      redactionSet,
    );
    expect(record.checks[0]?.failure?.summary).toHaveLength(300);
  });

  it('writes a record, a detail and a summary with no sentinel in any of them', async () => {
    const directory = historyDirectory();
    const store = new FileRunHistoryStore(directory);
    const runSource = source(
      {
        ...report('2026-12-18T10:00:00.000Z', [leakyCheck, passedCheck]),
        label: `nightly ${secret}`,
      },
      'r1',
    );
    const leakyRecord = await new RunHistoryService().record(
      { ...runSource, heartbeat: { ...heartbeat, reason: `refused ${secret}` } },
      scope(store),
    );
    expect(leakyRecord).toEqual([]);
    const files = listFiles(directory);
    expect(files).toHaveLength(4);
    expect(await sentinels.scanFiles(files)).toEqual([]);
    const [detail] = await store.readFailureDetails('eu-west', 'cards', 1);
    expect(detail?.check.steps[0]?.response?.excerpt).toBe('{"token":"{{env.API_KEY}}"}');
  });

  it('raises HistoryUnreadable and starts afresh when the summary is corrupt', async () => {
    const directory = historyDirectory();
    const store = new FileRunHistoryStore(directory);
    mkdirSync(join(directory, 'history', 'summary'), { recursive: true });
    writeFileSync(join(directory, 'history', 'summary', 'eu-west.json'), '{"schemaVersion":');
    const runSource = source(report('2026-12-18T10:00:00.000Z', [passedCheck]), 'r1');
    const diagnostics = await new RunHistoryService().record(runSource, scope(store));
    expect(diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.message])).toEqual([
      [
        'Monitor/HistoryUnreadable',
        'The run history summary cannot be read, so it starts afresh: it is not valid JSON.',
      ],
    ]);
    expect((await store.readSummary('eu-west')).summary?.checks.map((check) => check.name)).toEqual(
      ['accounts'],
    );
  });

  it('raises HistoryUnreadable and leaves the summary alone when it cannot be read', async () => {
    const directory = historyDirectory();
    const store = new FileRunHistoryStore(directory);
    const summaryPath = join(directory, 'history', 'summary', 'eu-west.json');
    mkdirSync(summaryPath, { recursive: true });
    const runSource = source(report('2026-12-18T10:00:00.000Z', [passedCheck]), 'r1');
    const diagnostics = await new RunHistoryService().record(runSource, scope(store));
    expect(diagnostics.map((diagnostic) => diagnostic.code)).toEqual(['Monitor/HistoryUnreadable']);
    expect(diagnostics[0]?.message).toContain('so it was not updated');
    expect(statSync(summaryPath).isDirectory()).toBe(true);
  });

  it('raises HistoryConflict, redacted, and skips only the summary when it changed', async () => {
    const directory = historyDirectory();
    const files = new FileRunHistoryStore(directory);
    const store = new ConflictingSummaryStore(directory);
    const runSource = source(report('2026-12-18T10:00:00.000Z', [failedCheck]), 'r1');
    const diagnostics = await new RunHistoryService().record(runSource, scope(store));
    expect(diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.severity])).toEqual([
      ['Monitor/HistoryConflict', 'warning'],
    ]);
    expect(sentinels.scanTexts(diagnostics.map((diagnostic) => diagnostic.message))).toEqual([]);
    expect(await files.readFailureDetails('eu-west', 'cards', 5)).toHaveLength(1);
  });

  it('never rejects: a store that throws is HistoryUnwritable, and an unwritten record writes nothing more', async () => {
    const throwing = new ThrowingRecordStore(historyDirectory());
    const refusing = new RefusingRecordStore(historyDirectory());
    const runSource = source(report('2026-12-18T10:00:00.000Z', [failedCheck]), 'r1');
    const service = new RunHistoryService();
    const [thrown] = await service.record(runSource, scope(throwing));
    const [refused, ...rest] = await service.record(runSource, scope(refusing));
    expect(thrown?.message).toBe('The run history cannot be written: disk gone.');
    expect(refused?.code).toBe('Monitor/HistoryUnwritable');
    expect(refused?.message).toContain('denied');
    expect(rest).toEqual([]);
  });

  it('deletes the day prefixes older than keepDays once a day', async () => {
    const directory = historyDirectory();
    const store = new PruneCountingStore(directory);
    const service = new RunHistoryService();
    for (const day of ['2026-11-01', '2026-11-18', '2026-11-19']) {
      const runSource = source(report(`${day}T10:00:00.000Z`, [passedCheck]), `old${day}`);
      await store.writeRecord(service.mapToRecord(runSource, redactionSet));
    }
    const runSource = source(report('2026-12-18T10:00:00.000Z', [passedCheck]), 'r1');
    expect(await service.record(runSource, scope(store))).toEqual([]);
    expect(store.prunes).toEqual([['eu-west', '2026-11-19', 100, '2025-11-14']]);
    expect(readdirSync(join(directory, 'history', 'runs', 'eu-west'))).toEqual([
      '2026-11-19',
      '2026-12-18',
    ]);
  });

  it('keeps the newest 100 failure details per check', async () => {
    const store = new PruneCountingStore(historyDirectory());
    const service = new RunHistoryService();
    const seeds = Array.from({ length: 105 }, (_, minute) => {
      const startedAt = new Date(Date.UTC(2026, 11, 10, 0, minute)).toISOString();
      return source(report(startedAt, [failedCheck]), `seed${minute}`);
    });
    await Promise.all(
      seeds
        .flatMap((seed) => service.mapToFailureDetails(seed, redactionSet))
        .map((detail) => store.writeFailureDetail(detail)),
    );
    const runSource = source(report('2026-12-18T10:00:00.000Z', [failedCheck]), 'r1');
    await service.record(runSource, scope(store));
    const kept = await store.readFailureDetails('eu-west', 'cards', 1000);
    expect(kept).toHaveLength(100);
    expect(kept[0]?.runId).toBe('r1');
    expect(kept.at(-1)?.runId).toBe('seed6');
  });

  it('prunes nothing on the second run of a day', async () => {
    const store = new PruneCountingStore(historyDirectory());
    const service = new RunHistoryService();
    const first = source(report('2026-12-18T10:00:00.000Z', [passedCheck]), 'r1');
    const second = source(report('2026-12-18T10:01:00.000Z', [passedCheck]), 'r2');
    const nextDay = source(report('2026-12-19T10:00:00.000Z', [passedCheck]), 'r3');
    await service.record(first, scope(store));
    await service.record(second, scope(store));
    expect(store.prunes).toHaveLength(1);
    await service.record(nextDay, scope(store, '2026-12-19T12:00:00.000Z'));
    expect(store.prunes).toHaveLength(2);
  });

  it('fails open: a prune that throws is one redacted HistoryUnwritable Warning', async () => {
    const store = new PruneCountingStore(historyDirectory());
    store.isFailing = true;
    const runSource = source(report('2026-12-18T10:00:00.000Z', [passedCheck]), 'r1');
    const diagnostics = await new RunHistoryService().record(runSource, scope(store));
    expect(diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.severity])).toEqual([
      ['Monitor/HistoryUnwritable', 'warning'],
    ]);
    expect(sentinels.scanTexts(diagnostics.map((diagnostic) => diagnostic.message))).toEqual([]);
  });
});
