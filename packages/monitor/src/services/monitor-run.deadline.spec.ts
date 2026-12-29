import { SpecPointerService } from '@stainlex/openapi';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createAlertChannel } from '../alert-channel.wiring.js';
import { defaultMonitorConcurrency } from '../constants/monitor-defaults.constant.js';
import {
  alertDeadlineReason,
  alertsEndBeforeLimitMs,
  checksEndBeforeLimitMs,
  serverlessHostTimeLimitMs,
} from '../constants/run-deadline.constant.js';
import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorFailureKind } from '../enums/monitor-failure-kind.enum.js';
import type { IMonitorCheckState } from '../interfaces/i-monitor-check-state.js';
import type { IMonitorHttpExchange } from '../interfaces/i-monitor-http-exchange.js';
import type { IMonitorHttpRequest } from '../interfaces/i-monitor-http-request.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { IMonitorStateRead } from '../interfaces/i-monitor-state-read.js';
import type { IMonitorStateWriteOutcome } from '../interfaces/i-monitor-state-write-outcome.js';
import type { IHttpRequester } from '../ports/http-requester.port.js';
import type { IMonitorStateStore } from '../ports/monitor-state-store.port.js';
import { RefusingScriptSandbox } from '../test-support/refusing-script-sandbox.spec-support.js';
import { AjvCompilingValidatorSource } from './ajv-compiling.validator-source.js';
import { buildCheckFileLoader, writeMonitorDirectory } from './check-file-loader.spec-support.js';
import { CheckRunService } from './check-run.service.js';
import { FileRunHistoryStore } from './file.run-history-store.js';
import { FileRunReportStore } from './file.run-report-store.js';
import { GlobalClock } from './global.clock.js';
import { GlobalMonotonicClock } from './global.monotonic-clock.js';
import { GlobalRandom } from './global.random.js';
import { GlobalTimer } from './global.timer.js';
import { MonitorRunService } from './monitor-run.service.js';
import { NotificationService } from './notification.service.js';
import { StepExecutorService } from './step-executor.service.js';
import { WebhookSlackNotifier } from './webhook.slack-notifier.js';

const startedAt = new Date('2026-12-29T10:00:00.000Z');
const slackUrl = 'http://127.0.0.1:1/slack';
const channelsText = `channels:
  a-oncall: { pagerduty: { routingKey: "{{env.PD_KEY}}" }, default: true }
  team: { slack: { webhook: "{{env.HOOK_TEAM}}" }, default: true }
`;

/** One request seen, and how long after the run's start. */
interface ISentRequest {
  method: string;
  url: string;
  afterMs: number;
}

/**
 * A network on the fake timers: `/slow` answers after 70 s, a POST to a dead address and any other GET hang for their
 * whole timeout, and any other POST is accepted at once.
 */
class SlowNetwork implements IHttpRequester {
  readonly sent: ISentRequest[] = [];

  constructor(private readonly deadHosts: readonly string[]) {}

  send(request: IMonitorHttpRequest, signal: AbortSignal): Promise<IMonitorHttpExchange> {
    const { method, url, timeoutMs } = request;
    this.sent.push({ method, url, afterMs: Date.now() - startedAt.getTime() });
    const isPost = method === 'POST';
    const isDead = isPost ? this.deadHosts.some((host) => url.includes(host)) : true;
    if (!isDead) {
      return Promise.resolve(this.answer(0));
    }
    const isSlow = url.endsWith('/slow');
    const waitMs = isSlow ? 70_000 : timeoutMs;
    return new Promise((resolve) => {
      const finish = (): void => resolve(isSlow ? this.answer(waitMs) : this.timeOut(waitMs));
      const handle = setTimeout(finish, waitMs);
      signal.addEventListener('abort', () => {
        clearTimeout(handle);
        resolve(this.timeOut(waitMs));
      });
    });
  }

  /** The POSTs whose address holds `host`. */
  postsTo(host: string): ISentRequest[] {
    return this.sent.filter(({ method, url }) => method === 'POST' && url.includes(host));
  }

  private answer(timeMs: number): IMonitorHttpExchange {
    return { status: 200, headers: {}, body: new Uint8Array(), timeMs, failure: null };
  }

  private timeOut(timeMs: number): IMonitorHttpExchange {
    const failure = { kind: MonitorFailureKind.timeout, reason: 'no answer in time' };
    return { status: 0, headers: {}, body: new Uint8Array(), timeMs, failure };
  }
}

/** A state store that keeps the last state written and how long after the run's start it was. */
class RecordingStateStore implements IMonitorStateStore {
  writtenAfterMs: number | null = null;

  constructor(public state: IMonitorState) {}

  read(): Promise<IMonitorStateRead> {
    return Promise.resolve({ state: this.state, problem: null, revision: null });
  }

  write(_path: string, state: IMonitorState): Promise<IMonitorStateWriteOutcome> {
    this.state = state;
    this.writtenAfterMs = Date.now() - startedAt.getTime();
    return Promise.resolve({ isWritten: true, problem: null, isConflict: false });
  }
}

/** A check of `steps` requests to `path`, each asserting a 200, with extra top-level lines. */
function checkText(name: string, path: string, steps = 1, lines: readonly string[] = []): string {
  const step = [
    `  - request: { method: GET, url: "http://127.0.0.1:1${path}" }`,
    '    assert: [{ source: status, is: equals, value: 200 }]',
  ];
  const listed = Array.from({ length: steps }, () => step).flat();
  return [`name: ${name}`, ...lines, 'steps:', ...listed, ''].join('\n');
}

/** `count` checks that each hang for the default 30 s, by name. */
function hangingChecks(count: number): Record<string, string> {
  return Object.fromEntries(
    Array.from({ length: count }, (_, index) => {
      const name = `c${String(index).padStart(3, '0')}`;
      return [`${name}.monitor.yml`, checkText(name, '/hang')];
    }),
  );
}

/** Runs the checks once under a 300 s host limit, moving the fake time on until the run has ended. */
async function runToEnd(
  checkFiles: Record<string, string>,
  network: SlowNetwork,
  stateStore: IMonitorStateStore,
): Promise<IMonitorRunReport> {
  const directory = writeMonitorDirectory({ ...checkFiles, 'config.yml': channelsText });
  const clock = new GlobalClock();
  const timer = new GlobalTimer();
  const parts = {
    clock,
    httpRequester: network,
    slackNotifier: new WebhookSlackNotifier(network),
  };
  const executor = new StepExecutorService(
    network,
    timer,
    new RefusingScriptSandbox(),
    new SpecPointerService(),
  );
  const service = new MonitorRunService(
    buildCheckFileLoader(),
    new CheckRunService(executor, timer, new GlobalMonotonicClock(), '1.2.3'),
    new NotificationService((name, config) => createAlertChannel(name, config, parts), timer),
    {
      clock,
      timer,
      httpRequester: network,
      random: new GlobalRandom(),
      stateStore,
      createRunHistoryStore: (history): FileRunHistoryStore => new FileRunHistoryStore(history),
      reportStore: new FileRunReportStore(),
      loadApiModel: { load: (): Promise<null> => Promise.resolve(null) },
      validatorSource: new AjvCompilingValidatorSource(),
    },
  );
  const run = { isEnded: false };
  const ended = service
    .run(
      {
        checkDirectory: directory,
        statePath: 'state.json',
        names: [],
        isDueOnly: false,
        environmentName: null,
        label: null,
        concurrency: defaultMonitorConcurrency,
        runnerIntervalMs: null,
        runnerLabel: null,
        isNotifying: true,
        repositoryRoot: directory,
        reportPath: null,
        overlapSkippedByName: new Map(),
        hostTimeLimitMs: serverlessHostTimeLimitMs,
        location: 'default',
        history: null,
        dashboard: null,
        includesDashboardExcerpts: true,
        environment: { PD_KEY: 'pd-key-0123456789', HOOK_TEAM: slackUrl },
        buildSource: {
          startDirectory: directory,
          configOverride: null,
          specOverrides: [],
          isVerbose: false,
          allowRemoteRefs: false,
        },
      },
      new AbortController().signal,
    )
    .finally(() => {
      run.isEnded = true;
    });
  while (!run.isEnded) {
    await vi.advanceTimersByTimeAsync(1000);
  }
  return ended;
}

/** The names of the report's checks that ended as `status`. */
function namesOf(report: IMonitorRunReport, status: MonitorCheckStatus): string[] {
  return report.checks.filter((check) => check.status === status).map(({ name }) => name);
}

/** A state entry of a check that last ran five minutes before the run. */
function entryOf(name: string, overrides: Partial<IMonitorCheckState>): IMonitorCheckState {
  return {
    name,
    lastRunAt: '2026-12-29T09:55:00.000Z',
    lastStatus: MonitorCheckStatus.passed,
    consecutiveFailures: 0,
    failingSince: null,
    scheduleIntervalMs: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'],
    now: startedAt,
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('MonitorRunService deadline (F50 task 1704)', () => {
  it('stops starting checks at the deadline and reports the rest as not run', async () => {
    const network = new SlowNetwork([]);
    const report = await runToEnd(
      hangingChecks(200),
      network,
      new RecordingStateStore({ schemaVersion: 1, checks: [] }),
    );
    const checksEndMs = serverlessHostTimeLimitMs - checksEndBeforeLimitMs;
    const requests = network.sent.filter(({ method }) => method === 'GET');

    expect(checksEndMs).toBe(185_000);
    // Six rounds of 16 end by 180 s; the seventh is under way at 185 s and is cut short, the other 88 never start.
    expect(namesOf(report, MonitorCheckStatus.failed)).toHaveLength(96);
    expect(requests).toHaveLength(112);
    expect(requests.every(({ afterMs }) => afterMs < checksEndMs)).toBe(true);
    const notRun = report.checks.filter(({ status }) => status === MonitorCheckStatus.notRun);
    expect(notRun).toHaveLength(104);
    expect(notRun.map(({ name }) => name)).toContain('c199');
    expect(notRun.every(({ attempts }) => attempts === 0)).toBe(true);
    expect(Date.parse(report.finishedAt) - startedAt.getTime()).toBe(checksEndMs);
  });

  it('starts with the checks the runs before it did not reach, so none starves (F50 task 1705)', async () => {
    const stateStore = new RecordingStateStore({ schemaVersion: 1, checks: [] });
    const reports: IMonitorRunReport[] = [];
    for (let run = 0; run < 3; run += 1) {
      reports.push(await runToEnd(hangingChecks(200), new SlowNetwork([]), stateStore));
    }
    const [first = [], second = [], third = []] = reports.map((report) =>
      namesOf(report, MonitorCheckStatus.failed),
    );

    expect(new Set([...first, ...second])).toHaveLength(192);
    expect(third).toEqual(expect.arrayContaining(['c192', 'c199']));
    expect(new Set([...first, ...second, ...third])).toHaveLength(200);
    for (const { checks } of reports) {
      expect(checks.map(({ name }) => name)).toEqual(checks.map(({ name }) => name).sort());
    }
  });

  it('sends alerts and writes state before 300 s when 100 checks hang', async () => {
    const network = new SlowNetwork(['pagerduty.com']);
    const stateStore = new RecordingStateStore({ schemaVersion: 1, checks: [] });
    const report = await runToEnd(hangingChecks(100), network, stateStore);
    const alertsEndMs = serverlessHostTimeLimitMs - alertsEndBeforeLimitMs;

    // PagerDuty, first by name, never answers; Slack still gets its message.
    expect(network.postsTo('/slack')).toHaveLength(1);
    const posts = [...network.postsTo('pagerduty.com'), ...network.postsTo('/slack')];
    expect(posts.every(({ afterMs }) => afterMs < alertsEndMs)).toBe(true);
    expect(report.deliveries?.at(-1)).toMatchObject({
      channel: 'team',
      status: DeliveryStatus.sent,
    });
    expect(report.deliveries?.some(({ reason }) => reason === alertDeadlineReason)).toBe(true);
    expect(stateStore.writtenAfterMs).toBeLessThanOrEqual(alertsEndMs);
    expect(stateStore.state.checks).toHaveLength(96);
  });

  it('writes the state in time when every channel is dead', async () => {
    const network = new SlowNetwork(['pagerduty.com', '/slack']);
    const stateStore = new RecordingStateStore({ schemaVersion: 1, checks: [] });
    await runToEnd(hangingChecks(100), network, stateStore);

    expect(network.postsTo('/slack')).not.toHaveLength(0);
    expect(stateStore.writtenAfterMs).toBeLessThanOrEqual(
      serverlessHostTimeLimitMs - alertsEndBeforeLimitMs,
    );
  });

  it('does not alert for a check that was not run', async () => {
    const network = new SlowNetwork([]);
    const checks = [
      entryOf('failing-before', {
        lastStatus: MonitorCheckStatus.failed,
        consecutiveFailures: 3,
        failingSince: '2026-12-29T09:40:00.000Z',
        openIncidents: ['a-oncall'],
      }),
      entryOf('passing-before', {}),
    ];
    const stateStore = new RecordingStateStore({ schemaVersion: 1, checks });
    const lines = ['timeoutMs: 120000'];
    const report = await runToEnd(
      {
        'failing-before.monitor.yml': checkText('failing-before', '/slow', 3, lines),
        'passing-before.monitor.yml': checkText('passing-before', '/slow', 3, lines),
      },
      network,
      stateStore,
    );

    expect(namesOf(report, MonitorCheckStatus.notRun)).toEqual([
      'failing-before',
      'passing-before',
    ]);
    expect(network.sent.filter(({ method }) => method === 'POST')).toEqual([]);
    expect(report.isFailing).toBe(false);
    expect(stateStore.writtenAfterMs).not.toBeNull();
    expect(stateStore.state.checks).toEqual(checks);
  });

  it('keeps the failure of a whole attempt when the deadline cuts its retry short', async () => {
    const network = new SlowNetwork([]);
    const stateStore = new RecordingStateStore({ schemaVersion: 1, checks: [] });
    const report = await runToEnd(
      { 'a.monitor.yml': checkText('a', '/hang', 1, ['timeoutMs: 100000', 'retries: 1']) },
      network,
      stateStore,
    );

    expect(report.checks[0]).toMatchObject({ status: MonitorCheckStatus.failed, attempts: 1 });
    expect(network.sent.filter(({ method }) => method === 'GET')).toHaveLength(2);
    expect(network.postsTo('/slack')).toHaveLength(1);
  });
});
