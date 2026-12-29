import type * as nodeFs from 'node:fs';
import type * as nodeFsPromises from 'node:fs/promises';

import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { SpecPointerService } from '@stainlex/openapi';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createAlertChannel } from './alert-channel.wiring.js';
import { MonitorCheckStatus } from './enums/monitor-check-status.enum.js';
import type { IMonitorHttpExchange } from './interfaces/i-monitor-http-exchange.js';
import type { IMonitorRunOnceRequest } from './interfaces/i-monitor-run-once-request.js';
import type { IMonitorRunRequest } from './interfaces/i-monitor-run-request.js';
import type { IMonitorRunnerParts } from './interfaces/i-monitor-runner-parts.js';
import type { IMonitorState } from './interfaces/i-monitor-state.js';
import type { IMonitorStateRead } from './interfaces/i-monitor-state-read.js';
import type { IMonitorStateWriteOutcome } from './interfaces/i-monitor-state-write-outcome.js';
import type { IMonitorStateStore } from './ports/monitor-state-store.port.js';
import type { IRunLease } from './ports/run-lease.port.js';
import type { IRunReportStore } from './ports/run-report-store.port.js';
import { runMonitorOnce } from './run-monitor-once.function.js';
import { AjvCompilingValidatorSource } from './services/ajv-compiling.validator-source.js';
import { FileRunHistoryStore } from './services/file.run-history-store.js';
import { GlobalRandom } from './services/global.random.js';
import { InMemoryMonitorFileSource } from './services/in-memory.monitor-file-source.js';
import { MonitorRunService } from './services/monitor-run.service.js';
import { NoRunLease } from './services/no.run-lease.js';
import { FakeClock, HoldingTimer } from './test-support/fake-time.spec-support.js';
import { RefusingScriptSandbox } from './test-support/refusing-script-sandbox.spec-support.js';

/** Every `node:fs` function throws, so a run that touched the disk fails the spec. */
vi.mock('node:fs', async (importOriginal) => {
  const original = await importOriginal<typeof nodeFs>();
  return Object.fromEntries(
    Object.entries(original).map(([name, value]) => [
      name,
      typeof value === 'function'
        ? (): never => {
            throw new Error(`node:fs.${name} was called`);
          }
        : value,
    ]),
  );
});

vi.mock('node:fs/promises', async (importOriginal) => {
  const original = await importOriginal<typeof nodeFsPromises>();
  return Object.fromEntries(
    Object.entries(original).map(([name, value]) => [
      name,
      typeof value === 'function'
        ? (): Promise<never> => Promise.reject(new Error(`node:fs/promises.${name} was called`))
        : value,
    ]),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** A state store held in memory, which records every write. */
class MemoryStateStore implements IMonitorStateStore {
  readonly writes: IMonitorState[] = [];

  constructor(private state: IMonitorState = { schemaVersion: 1, checks: [] }) {}

  read(): Promise<IMonitorStateRead> {
    return Promise.resolve({ state: this.state, problem: null, revision: null });
  }

  write(_path: string, state: IMonitorState): Promise<IMonitorStateWriteOutcome> {
    this.writes.push(state);
    this.state = state;
    return Promise.resolve({ isWritten: true, problem: null, isConflict: false });
  }
}

/** A report store held in memory, which records every write and prune. */
class MemoryReportStore implements IRunReportStore {
  readonly writtenPaths: string[] = [];

  readonly prunes: Array<[string, number]> = [];

  write(path: string, chunks: Iterable<string>): Promise<void> {
    this.writtenPaths.push(path);
    expect([...chunks].join('')).toContain('<html');
    return Promise.resolve();
  }

  prune(directory: string, kept: number): Promise<void> {
    this.prunes.push([directory, kept]);
    return Promise.resolve();
  }
}

/** A lease that answers with `isGranted` and records every call. */
class RecordingLease implements IRunLease {
  readonly calls: string[] = [];

  constructor(private readonly isGranted: boolean) {}

  take(holder: string): Promise<boolean> {
    this.calls.push(`take ${holder}`);
    return Promise.resolve(this.isGranted);
  }

  giveBack(holder: string): Promise<void> {
    this.calls.push(`giveBack ${holder}`);
    return Promise.resolve();
  }
}

const okExchange: IMonitorHttpExchange = {
  status: 200,
  headers: {},
  body: new Uint8Array(),
  timeMs: 1,
  failure: null,
};

/** A check that requests one URL and asserts a 200, with an optional schedule. */
function requestCheck(name: string, schedule: string | null): string {
  return [
    `name: ${name}`,
    ...(schedule === null ? [] : [`schedule: { every: ${schedule} }`]),
    'steps:',
    '  - request:',
    '      method: GET',
    '      url: https://example.test/ok',
    '    assert:',
    '      - source: status',
    '        is: equals',
    '        value: 200',
    '',
  ].join('\n');
}

/** The runner parts over memory, with the requests sent and the Slack posts recorded. */
function buildParts(
  files: ReadonlyArray<{ path: string; text: string }>,
  overrides: Partial<IMonitorRunnerParts> = {},
): { parts: IMonitorRunnerParts; requests: string[]; posts: string[] } {
  const clock = new FakeClock();
  const requests: string[] = [];
  const posts: string[] = [];
  const parts: IMonitorRunnerParts = {
    clock,
    monotonicClock: clock,
    httpRequester: {
      send: (request) => {
        requests.push(request.url);
        return Promise.resolve(okExchange);
      },
    },
    slackNotifier: {
      post: (delivery) => {
        posts.push(delivery.webhookUrl);
        return Promise.reject(new Error('no Slack post here'));
      },
    },
    alertChannels: (name, config) => createAlertChannel(name, config, parts),
    stateStore: new MemoryStateStore(),
    createRunHistoryStore: (history) => new FileRunHistoryStore(history),
    reportStore: new MemoryReportStore(),
    scriptSandbox: new RefusingScriptSandbox(),
    fileSource: new InMemoryMonitorFileSource(files),
    timer: new HoldingTimer(),
    yamlSourceService: createSourcePositionsModule().yamlSourceService,
    specPointerService: new SpecPointerService(),
    generatorVersion: '1.2.3',
    loadApiModel: { load: () => Promise.resolve(null) },
    validatorSource: new AjvCompilingValidatorSource(),
    runLease: new NoRunLease(),
    random: new GlobalRandom(),
    ...overrides,
  };
  return { parts, requests, posts };
}

const request: IMonitorRunOnceRequest = {
  checkDirectory: 'monitors',
  statePath: 'state/monitor-state.json',
  location: 'default',
  history: null,
  dashboard: null,
  includesDashboardExcerpts: true,
  concurrency: 4,
  hostTimeLimitMs: 300_000,
  reportDirectory: 'state/reports',
  environment: {},
  environmentName: null,
  runnerLabel: 'AWS Lambda',
  label: null,
  buildSource: {
    startDirectory: '.',
    configOverride: null,
    specOverrides: [],
    isVerbose: false,
    allowRemoteRefs: false,
  },
};

const hourlyCheck = [{ path: 'monitors/a.monitor.yml', text: requestCheck('a', '1h') }];

describe('runMonitorOnce (F48, M16 task 1008)', () => {
  it('runs a request check from an in-memory file source without touching the disk', async () => {
    const reportStore = new MemoryReportStore();
    const { parts, requests } = buildParts(hourlyCheck, { reportStore });
    const report = await runMonitorOnce(request, parts, new AbortController().signal);
    expect(report.checks.map(({ name, status }) => [name, status])).toEqual([
      ['a', MonitorCheckStatus.passed],
    ]);
    expect(requests).toEqual(['https://example.test/ok']);
    expect(reportStore.writtenPaths).toEqual(['state/reports/2026-01-01T00-00-00.000Z.html']);
    expect(reportStore.prunes).toEqual([['state/reports', 20]]);
  });

  it('runs nothing and posts nothing when the lease is held', async () => {
    const lease = new RecordingLease(false);
    const stateStore = new MemoryStateStore();
    const reportStore = new MemoryReportStore();
    const { parts, requests, posts } = buildParts(hourlyCheck, {
      runLease: lease,
      stateStore,
      reportStore,
    });
    const report = await runMonitorOnce(request, parts, new AbortController().signal);
    expect(report.checks).toEqual([]);
    expect(report.diagnostics.map(({ code, severity }) => [code, severity])).toEqual([
      ['Monitor/RunLeaseHeld', DiagnosticSeverity.warning],
    ]);
    expect(requests).toEqual([]);
    expect(posts).toEqual([]);
    expect(stateStore.writes).toEqual([]);
    expect(reportStore.writtenPaths).toEqual([]);
    expect(lease.calls).toHaveLength(1);
  });

  it('gives the lease back after a successful run', async () => {
    const lease = new RecordingLease(true);
    const { parts } = buildParts(hourlyCheck, { runLease: lease });
    await runMonitorOnce(request, parts, new AbortController().signal);
    expect(lease.calls.map((call) => call.split(' ')[0])).toEqual(['take', 'giveBack']);
  });

  it('writes no report when reportDirectory is null', async () => {
    const reportStore = new MemoryReportStore();
    const { parts } = buildParts(hourlyCheck, { reportStore });
    await runMonitorOnce(
      { ...request, reportDirectory: null },
      parts,
      new AbortController().signal,
    );
    expect(reportStore.writtenPaths).toEqual([]);
    expect(reportStore.prunes).toEqual([]);
  });

  it("surfaces the run's error when giving the lease back also fails", async () => {
    const { parts } = buildParts(hourlyCheck, {
      runLease: {
        take: () => Promise.resolve(true),
        giveBack: () => Promise.reject(new Error('lease store down')),
      },
      stateStore: {
        read: () => Promise.reject(new Error('the state store is down')),
        write: () => Promise.reject(new Error('the state store is down')),
      },
    });
    await expect(runMonitorOnce(request, parts, new AbortController().signal)).rejects.toThrow(
      'the state store is down',
    );
  });

  it('gives the lease back when the run throws', async () => {
    const lease = new RecordingLease(true);
    const { parts } = buildParts(hourlyCheck, {
      runLease: lease,
      stateStore: {
        read: () => Promise.reject(new Error('the state store is down')),
        write: () => Promise.reject(new Error('the state store is down')),
      },
    });
    await expect(runMonitorOnce(request, parts, new AbortController().signal)).rejects.toThrow(
      'the state store is down',
    );
    const [taken, given] = lease.calls;
    expect(taken?.startsWith('take AWS Lambda-')).toBe(true);
    expect(given).toBe(taken?.replace('take', 'giveBack'));
  });

  it('runs only the due checks with a one-minute runner interval', async () => {
    const stateStore = new MemoryStateStore({
      schemaVersion: 1,
      checks: [
        {
          name: 'recent',
          lastRunAt: '2025-12-31T23:55:00.000Z',
          lastStatus: MonitorCheckStatus.passed,
          consecutiveFailures: 0,
          failingSince: null,
          scheduleIntervalMs: 3_600_000,
        },
      ],
    });
    const run = vi.spyOn(MonitorRunService.prototype, 'run');
    const { parts } = buildParts(
      [
        { path: 'monitors/recent.monitor.yml', text: requestCheck('recent', '1h') },
        { path: 'monitors/stale.monitor.yml', text: requestCheck('stale', '1h') },
      ],
      { stateStore },
    );
    const report = await runMonitorOnce(request, parts, new AbortController().signal);
    expect(report.checks.map(({ name }) => name)).toEqual(['stale']);
    const sent: IMonitorRunRequest | undefined = run.mock.calls[0]?.[0];
    expect(sent).toMatchObject({
      names: [],
      isDueOnly: true,
      runnerIntervalMs: 60_000,
      isNotifying: true,
      runnerLabel: 'AWS Lambda',
      repositoryRoot: 'monitors',
      environmentName: null,
    });
    expect(sent?.overlapSkippedByName.size).toBe(0);
  });

  it('runs every check in the environment the deploy names', async () => {
    const run = vi.spyOn(MonitorRunService.prototype, 'run');
    const { parts } = buildParts(hourlyCheck);
    await runMonitorOnce(
      { ...request, environmentName: 'production' },
      parts,
      new AbortController().signal,
    );
    expect(run.mock.calls[0]?.[0].environmentName).toBe('production');
  });

  it('runs every check in the environment the request names', async () => {
    const run = vi.spyOn(MonitorRunService.prototype, 'run');
    const { parts } = buildParts(hourlyCheck);
    await runMonitorOnce(
      { ...request, environmentName: 'staging' },
      parts,
      new AbortController().signal,
    );
    const sent: IMonitorRunRequest | undefined = run.mock.calls[0]?.[0];
    expect(sent?.environmentName).toBe('staging');
  });
});
