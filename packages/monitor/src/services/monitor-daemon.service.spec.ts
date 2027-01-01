import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { SpecPointerService } from '@stainlex/openapi';

import { partialWriteIntervalMs } from '../constants/partial-run-write.constant.js';
import { HeartbeatStatus } from '../enums/heartbeat-status.enum.js';
import type { IHeartbeatResult } from '../interfaces/i-heartbeat-result.js';
import type { IMonitorDaemonRequest } from '../interfaces/i-monitor-daemon-request.js';
import type { IMonitorRunListener } from '../interfaces/i-monitor-run-listener.js';
import type { IMonitorHttpExchange } from '../interfaces/i-monitor-http-exchange.js';
import type { IMonitorHttpRequest } from '../interfaces/i-monitor-http-request.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { IMonitorStateRead } from '../interfaces/i-monitor-state-read.js';
import type { IMonitorStateWriteOutcome } from '../interfaces/i-monitor-state-write-outcome.js';
import type { ISlackDelivery } from '../interfaces/i-slack-delivery.js';
import type { ISlackDeliveryOutcome } from '../interfaces/i-slack-delivery-outcome.js';
import type { IHttpRequester } from '../ports/http-requester.port.js';
import type { IMonitorStateStore } from '../ports/monitor-state-store.port.js';
import type { ISlackNotifier } from '../ports/slack-notifier.port.js';
import type { ITimer } from '../ports/timer.port.js';
import { FakeClock, FakeTimer } from '../test-support/fake-time.spec-support.js';
import { RefusingScriptSandbox } from '../test-support/refusing-script-sandbox.spec-support.js';
import { AjvCompilingValidatorSource } from './ajv-compiling.validator-source.js';
import { buildCheckFileLoader, writeMonitorDirectory } from './check-file-loader.spec-support.js';
import { CheckRunService } from './check-run.service.js';
import { FileRunHistoryStore } from './file.run-history-store.js';
import { FileRunReportStore } from './file.run-report-store.js';
import { GlobalRandom } from './global.random.js';
import { JsonFileMonitorStateStore } from './json-file.monitor-state-store.js';
import { MonitorDaemonService } from './monitor-daemon.service.js';
import { MonitorRunService } from './monitor-run.service.js';
import { NotificationService } from './notification.service.js';
import { createAlertChannel } from '../alert-channel.wiring.js';
import { StepExecutorService } from './step-executor.service.js';

const minuteMs = 60_000;
const dayMs = 24 * 60 * minuteMs;
const startInstant = new Date('2026-01-01T00:00:00.000Z');
const slackHook = 'https://hooks.example.test/services/T000/B000/daemon';

/** Answers every request with a 200; each exchange takes `durationMs` of fake time and may call a hook first. */
class ScriptedRequester implements IHttpRequester {
  /** When each request started, in milliseconds after the start instant. */
  readonly startedAtMs: number[] = [];

  /** The URL of each request, in order. */
  readonly urls: string[] = [];

  inFlight = 0;

  maxInFlight = 0;

  constructor(
    private readonly clock: FakeClock,
    private readonly durationMs = 0,
    private readonly onSend: (sendNumber: number) => void = () => undefined,
  ) {}

  send(request: IMonitorHttpRequest): Promise<IMonitorHttpExchange> {
    this.startedAtMs.push(this.clock.nowMs());
    this.urls.push(request.url);
    this.inFlight += 1;
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    this.onSend(this.startedAtMs.length);
    this.clock.advance(this.durationMs);
    this.inFlight -= 1;
    return Promise.resolve({
      status: 200,
      headers: {},
      body: new Uint8Array(),
      timeMs: this.durationMs,
      failure: null,
    });
  }
}

/** Accepts and records every Slack post, calling `onPost` after each. */
class RecordingSlackNotifier implements ISlackNotifier {
  readonly deliveries: ISlackDelivery[] = [];

  onPost: () => void = () => undefined;

  post(delivery: ISlackDelivery): Promise<ISlackDeliveryOutcome> {
    this.deliveries.push(delivery);
    this.onPost();
    return Promise.resolve({ isDelivered: true, status: 200, retryAfterMs: null, reason: null });
  }
}

/** The JSON state store, except that its first write throws, as a full disk would. */
class FailingOnceStateStore implements IMonitorStateStore {
  private readonly inner = new JsonFileMonitorStateStore(new AjvCompilingValidatorSource());

  private hasFailed = false;

  read(path: string): Promise<IMonitorStateRead> {
    return this.inner.read(path);
  }

  write(
    path: string,
    state: IMonitorState,
    revision: string | null,
  ): Promise<IMonitorStateWriteOutcome> {
    if (!this.hasFailed) {
      this.hasFailed = true;
      return Promise.reject(new Error('ENOSPC: no space left on device'));
    }
    return this.inner.write(path, state, revision);
  }
}

/** A fake timer that aborts the daemon once the clock reaches a deadline. */
class DeadlineTimer implements ITimer {
  constructor(
    private readonly inner: FakeTimer,
    private readonly clock: FakeClock,
    private readonly deadlineMs: number,
    private readonly controller: AbortController,
  ) {}

  async wait(durationMs: number, signal: AbortSignal): Promise<void> {
    await this.inner.wait(durationMs, signal);
    if (this.clock.nowMs() >= this.deadlineMs) {
      this.controller.abort();
    }
  }
}

/** A fake timer whose waits for the next fire end `latenessMs` late, as on a real machine, where a pass takes time too. */
class LateTimer implements ITimer {
  constructor(
    private readonly inner: ITimer,
    private readonly clock: FakeClock,
    private readonly latenessMs: number,
  ) {}

  async wait(durationMs: number, signal: AbortSignal): Promise<void> {
    await this.inner.wait(durationMs, signal);
    if (durationMs !== partialWriteIntervalMs) {
      this.clock.advance(this.latenessMs);
    }
  }
}

/** A fake timer that reads the health file when the daemon first waits, then aborts it. */
class HealthReadingTimer implements ITimer {
  healthText: string | null = null;

  constructor(
    private readonly inner: FakeTimer,
    private readonly healthPath: string,
    private readonly controller: AbortController,
  ) {}

  async wait(durationMs: number, signal: AbortSignal): Promise<void> {
    if (durationMs !== partialWriteIntervalMs) {
      this.healthText = readFileSync(this.healthPath, 'utf8');
      this.controller.abort();
    }
    await this.inner.wait(durationMs, signal);
  }
}

/** One daemon over a fresh check directory, with its fakes. */
interface IDaemonHarness {
  directory: string;
  clock: FakeClock;
  controller: AbortController;
  notifier: RecordingSlackNotifier;
  stateStore: IMonitorStateStore;
  reports: IMonitorRunReport[];
  passFailures: string[];
  heartbeatFailures: IHeartbeatResult[];
  statePath: string;
  reportDirectory: string;
  environment: Record<string, string>;
}

/** A check that runs every minute, requests one URL and posts every run to Slack. */
const everyMinuteCheck = [
  'name: heartbeat',
  'schedule: { every: 1m }',
  'notify: every-run',
  'slack: { webhook: "{{env.SLACK_HOOK}}" }',
  'steps:',
  '  - request: { method: GET, url: "https://api.example.test/ok" }',
  '    assert:',
  '      - { source: status, is: equals, value: 200 }',
  '',
].join('\n');

/**
 * Builds the harness over a directory holding the one check given (the every-minute check by default) and, when
 * given, `config.yml`.
 */
function buildHarness(
  checkText = everyMinuteCheck,
  environment: Record<string, string> = { SLACK_HOOK: slackHook },
  settingsText: string | null = null,
): IDaemonHarness {
  const directory = writeMonitorDirectory({
    'heartbeat.monitor.yml': checkText,
    ...(settingsText === null ? {} : { 'config.yml': settingsText }),
  });
  const controller = new AbortController();
  const reports: IMonitorRunReport[] = [];
  return {
    directory,
    clock: new FakeClock(startInstant),
    controller,
    notifier: new RecordingSlackNotifier(),
    stateStore: new JsonFileMonitorStateStore(new AjvCompilingValidatorSource()),
    reports,
    passFailures: [],
    heartbeatFailures: [],
    statePath: join(directory, 'state', 'state.json'),
    reportDirectory: join(directory, 'state', 'reports'),
    environment,
  };
}

/**
 * Runs the daemon until its controller aborts; each completed run's report lands in `harness.reports`, and
 * `stopAfterRuns` aborts after that many completed runs.
 */
async function runDaemon(
  harness: IDaemonHarness,
  requester: IHttpRequester,
  timer: ITimer,
  stopAfterRuns: number | null,
): Promise<void> {
  const stateStore = harness.stateStore;
  const reportStore = new FileRunReportStore();
  const runService = new MonitorRunService(
    buildCheckFileLoader(),
    new CheckRunService(
      new StepExecutorService(
        requester,
        timer,
        new RefusingScriptSandbox(),
        new SpecPointerService(),
      ),
      timer,
      harness.clock,
      '1.2.3',
    ),
    new NotificationService(
      (name, config) =>
        createAlertChannel(name, config, {
          slackNotifier: harness.notifier,
          httpRequester: requester,
          clock: harness.clock,
        }),
      timer,
    ),
    {
      clock: harness.clock,
      httpRequester: requester,
      timer,
      random: new GlobalRandom(),
      stateStore,
      reportStore,
      createRunHistoryStore: (history): FileRunHistoryStore => new FileRunHistoryStore(history),
      validatorSource: new AjvCompilingValidatorSource(),
      loadApiModel: { load: (): Promise<null> => Promise.resolve(null) },
    },
  );
  const daemon = new MonitorDaemonService(runService, buildCheckFileLoader(), {
    clock: harness.clock,
    timer,
    stateStore,
    reportStore,
    httpRequester: requester,
  });
  const request: IMonitorDaemonRequest = {
    checkDirectory: harness.directory,
    statePath: harness.statePath,
    location: 'default',
    history: null,
    dashboard: null,
    includesDashboardExcerpts: true,
    environmentName: null,
    label: null,
    concurrency: 4,
    runnerIntervalMs: null,
    runnerLabel: null,
    isNotifying: true,
    repositoryRoot: harness.directory,
    environment: harness.environment,
    buildSource: {
      startDirectory: harness.directory,
      configOverride: null,
      specOverrides: [],
      isVerbose: false,
      allowRemoteRefs: false,
    },
  };
  const listener: IMonitorRunListener = {
    onRun: (report: IMonitorRunReport): void => {
      harness.reports.push(report);
      if (harness.reports.length === stopAfterRuns) {
        harness.controller.abort();
      }
    },
    onPassFailed: (message: string): void => {
      harness.passFailures.push(message);
    },
    onHeartbeatFailed: (heartbeat: IHeartbeatResult): void => {
      harness.heartbeatFailures.push(heartbeat);
    },
  };
  await daemon.run(request, listener, harness.controller.signal);
}

/** The daemon's saved report files, oldest first. */
function listReportFiles(harness: IDaemonHarness): string[] {
  return existsSync(harness.reportDirectory) ? readdirSync(harness.reportDirectory).sort() : [];
}

/** The report file name of a run started `offsetMs` after the start instant. */
function reportNameAt(offsetMs: number): string {
  return `${new Date(startInstant.getTime() + offsetMs).toISOString().replaceAll(':', '-')}.html`;
}

/** The state file's `lastRunAt` of the one check. */
async function readLastRunAt(harness: IDaemonHarness): Promise<string | undefined> {
  return (
    await new JsonFileMonitorStateStore(new AjvCompilingValidatorSource()).read(harness.statePath)
  ).state.checks[0]?.lastRunAt;
}

describe('MonitorDaemonService (F48, task 944)', () => {
  it('runs a 1-minute check 1 440 times in 24 hours with no missed run', async () => {
    const harness = buildHarness();
    const timer = new DeadlineTimer(
      new FakeTimer(harness.clock),
      harness.clock,
      dayMs,
      harness.controller,
    );
    await runDaemon(harness, new ScriptedRequester(harness.clock), timer, null);

    expect(harness.reports).toHaveLength(1440);
    const startTimes = harness.reports.map(({ startedAt }) => Date.parse(startedAt));
    expect(
      startTimes.every((time, index) => time === startInstant.getTime() + index * minuteMs),
    ).toBe(true);
    const checks = harness.reports.flatMap((report) => report.checks);
    expect(
      checks.every(({ missedRuns, overlapSkipped }) => missedRuns === 0 && overlapSkipped === 0),
    ).toBe(true);
    expect(await readLastRunAt(harness)).toBe('2026-01-01T23:59:00.000Z');
  }, 180_000);

  it('pings on a daemon pass with nothing due', async () => {
    const hourlyCheck = everyMinuteCheck.replace('every: 1m', 'every: 1h');
    const heartbeatUrl = 'https://hc.example.test/ping/daemon';
    const harness = buildHarness(
      hourlyCheck,
      { SLACK_HOOK: slackHook, HB_URL: heartbeatUrl },
      'heartbeat: { url: "{{env.HB_URL}}" }\n',
    );
    const timer = new DeadlineTimer(
      new FakeTimer(harness.clock),
      harness.clock,
      5 * minuteMs,
      harness.controller,
    );
    const requester = new ScriptedRequester(harness.clock);
    await runDaemon(harness, requester, timer, null);

    expect(harness.reports).toHaveLength(1);
    expect(harness.reports[0]?.heartbeat?.status).toBe(HeartbeatStatus.pinged);
    const pings = requester.urls.filter((url) => url === heartbeatUrl);
    expect(pings.length).toBeGreaterThan(harness.reports.length);
    expect(harness.heartbeatFailures).toEqual([]);
  });

  it('never starts a check that is still running', async () => {
    const harness = buildHarness();
    const requester = new ScriptedRequester(harness.clock, 150_000);
    await runDaemon(harness, requester, new FakeTimer(harness.clock), 2);

    expect(requester.maxInFlight).toBe(1);
    expect(requester.startedAtMs).toEqual([0, 180_000]);
  });

  it('fires a 1-minute check whose run takes 40 s once a minute, without drift', async () => {
    const harness = buildHarness();
    const requester = new ScriptedRequester(harness.clock, 40_000);
    await runDaemon(harness, requester, new FakeTimer(harness.clock), 4);

    expect(requester.startedAtMs).toEqual([0, minuteMs, 2 * minuteMs, 3 * minuteMs]);
    expect(harness.reports.map((report) => report.checks[0]?.overlapSkipped)).toEqual([0, 0, 0, 0]);
  });

  it('keeps a 1-minute check on its minute for a day when every run starts 300 ms late', async () => {
    const harness = buildHarness();
    const timer = new LateTimer(
      new DeadlineTimer(new FakeTimer(harness.clock), harness.clock, dayMs, harness.controller),
      harness.clock,
      300,
    );
    await runDaemon(harness, new ScriptedRequester(harness.clock), timer, null);

    const startOffsetsMs = harness.reports.map(
      ({ startedAt }) => Date.parse(startedAt) - startInstant.getTime(),
    );
    expect(startOffsetsMs).toHaveLength(1440);
    expect(startOffsetsMs.at(-1)).toBe(1439 * minuteMs + 300);
    const checks = harness.reports.flatMap((report) => report.checks);
    expect(
      checks.every(({ missedRuns, overlapSkipped }) => missedRuns === 0 && overlapSkipped === 0),
    ).toBe(true);
  }, 180_000);

  it('counts no overlap for the fires that passed before a late run started', async () => {
    const harness = buildHarness();
    const timer = new LateTimer(new FakeTimer(harness.clock), harness.clock, 90_000);
    const requester = new ScriptedRequester(harness.clock, 40_000);
    await runDaemon(harness, requester, timer, 3);

    // The run due at 60 s starts at 150 s, past the fire of 120 s, and ends at 190 s, so only 180 s fell while it ran.
    expect(requester.startedAtMs).toEqual([0, 150_000, 330_000]);
    expect(harness.reports.map((report) => report.checks[0]?.overlapSkipped)).toEqual([0, 0, 1]);
  });

  it('goes on at the next fire after a pass whose state write failed', async () => {
    const harness = buildHarness();
    harness.stateStore = new FailingOnceStateStore();
    const requester = new ScriptedRequester(harness.clock);
    await runDaemon(harness, requester, new FakeTimer(harness.clock), 1);

    expect(requester.startedAtMs).toEqual([0, minuteMs]);
    expect(harness.passFailures).toEqual([
      "2026-01-01T00:00:00.000Z The daemon's pass failed; it goes on at the next fire: ENOSPC: no space left on device",
    ]);
    expect(harness.reports[0]?.startedAt).toBe('2026-01-01T00:01:00.000Z');
    expect(await readLastRunAt(harness)).toBe('2026-01-01T00:01:00.000Z');
  });

  it('writes the state once Slack accepted the message, even when interrupted after it', async () => {
    const harness = buildHarness();
    harness.notifier.onPost = (): void => harness.controller.abort();
    await runDaemon(
      harness,
      new ScriptedRequester(harness.clock),
      new FakeTimer(harness.clock),
      null,
    );

    expect(harness.notifier.deliveries).toHaveLength(1);
    expect(harness.reports).toHaveLength(1);
    expect(await readLastRunAt(harness)).toBe('2026-01-01T00:00:00.000Z');
    expect(listReportFiles(harness)).toEqual([reportNameAt(0)]);
  });

  it("keeps the last completed run's state on SIGTERM", async () => {
    const harness = buildHarness();
    const requester = new ScriptedRequester(harness.clock, 0, (sendNumber) => {
      if (sendNumber === 2) {
        harness.controller.abort();
      }
    });
    await runDaemon(harness, requester, new FakeTimer(harness.clock), null);

    expect(harness.reports).toHaveLength(1);
    expect(await readLastRunAt(harness)).toBe('2026-01-01T00:00:00.000Z');
    expect(listReportFiles(harness)).toEqual([reportNameAt(0)]);
  });

  it('sends no message for a run interrupted by shutdown', async () => {
    const harness = buildHarness();
    const requester = new ScriptedRequester(harness.clock, 0, (sendNumber) => {
      if (sendNumber === 2) {
        harness.controller.abort();
      }
    });
    await runDaemon(harness, requester, new FakeTimer(harness.clock), null);

    expect(requester.startedAtMs).toEqual([0, minuteMs]);
    expect(harness.notifier.deliveries).toHaveLength(1);
    expect(harness.reports).toHaveLength(1);
  });

  it('reports overlapSkipped in the next run', async () => {
    const harness = buildHarness();
    await runDaemon(
      harness,
      new ScriptedRequester(harness.clock, 150_000),
      new FakeTimer(harness.clock),
      2,
    );

    expect(harness.reports.map((report) => report.checks[0]?.overlapSkipped)).toEqual([0, 2]);
    expect(harness.reports.map((report) => report.checks[0]?.missedRuns)).toEqual([0, 0]);
    const overlap = 'skipped 2 scheduled runs while the previous run was still going';
    expect(harness.notifier.deliveries[1]?.body.text).toContain(`⚠️ *heartbeat* ${overlap}`);
    expect(
      readFileSync(join(harness.reportDirectory, reportNameAt(3 * minuteMs)), 'utf8'),
    ).toContain(`This check ${overlap}.</p>`);
  });

  it('names the saved report path in the Slack card when there is no CI run URL', async () => {
    const harness = buildHarness();
    await runDaemon(harness, new ScriptedRequester(harness.clock), new FakeTimer(harness.clock), 1);

    const savedPath = join(harness.reportDirectory, reportNameAt(0));
    expect(existsSync(savedPath)).toBe(true);
    expect(harness.notifier.deliveries).toHaveLength(1);
    expect(harness.notifier.deliveries[0]?.body.text).toContain(
      `Full report saved at ${savedPath}.`,
    );
  });

  it('alerts and keys state by the real check name when an environment value is part of it', async () => {
    const stagedCheck = everyMinuteCheck.replace(
      'url: "https://api.example.test/ok" }',
      'url: "https://api.example.test/ok", headers: { X-Stage: "{{env.STAGE}}" } }',
    );
    const harness = buildHarness(stagedCheck, { SLACK_HOOK: slackHook, STAGE: 'beat' });
    const requester = new ScriptedRequester(harness.clock);
    await runDaemon(harness, requester, new FakeTimer(harness.clock), 2);

    expect(requester.startedAtMs).toEqual([0, minuteMs]);
    expect(harness.reports.map((report) => report.checks[0]?.name)).toEqual([
      'heartbeat',
      'heartbeat',
    ]);
    expect(harness.notifier.deliveries).toHaveLength(2);
    expect(harness.notifier.deliveries[0]?.body.attachments[0]?.title).toBe('monitor: heartbeat');
    expect(
      (
        await new JsonFileMonitorStateStore(new AjvCompilingValidatorSource()).read(
          harness.statePath,
        )
      ).state.checks[0]?.name,
    ).toBe('heartbeat');
  });

  it('records health on a pass with nothing due', async () => {
    const harness = buildHarness();
    const timer = new HealthReadingTimer(
      new FakeTimer(harness.clock),
      join(harness.directory, 'state', 'daemon-health.json'),
      harness.controller,
    );
    await runDaemon(harness, new ScriptedRequester(harness.clock), timer, null);

    expect(JSON.parse(timer.healthText ?? '')).toEqual({
      writtenAt: '2026-01-01T00:00:00.000Z',
      staleAfter: '2026-01-01T00:02:00.000Z',
    });
  });

  it('refuses a missing check directory before its first pass, never looping on it', async () => {
    const harness = buildHarness();
    const missing = { ...harness, directory: join(harness.directory, 'nothere') };
    const timer = new FakeTimer(harness.clock);

    await expect(
      runDaemon(missing, new ScriptedRequester(harness.clock), timer, null),
    ).rejects.toMatchObject({ code: 'checkDirectoryMissing', exitCode: 2 });
    expect(missing.passFailures).toEqual([]);
    expect(missing.reports).toEqual([]);
  });

  it('keeps running when the health file cannot be written', async () => {
    const harness = buildHarness();
    mkdirSync(join(harness.directory, 'state', 'daemon-health.json'), { recursive: true });
    await runDaemon(harness, new ScriptedRequester(harness.clock), new FakeTimer(harness.clock), 2);

    expect(harness.reports).toHaveLength(2);
    expect(harness.passFailures.length).toBeGreaterThan(0);
    expect(
      harness.passFailures.every((message) =>
        message.includes("The daemon's health file was not written"),
      ),
    ).toBe(true);
  });
});
