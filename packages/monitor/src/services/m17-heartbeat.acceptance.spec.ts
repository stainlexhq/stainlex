import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createConformanceModule,
  ScriptedAction,
  type IScriptedRoute,
  type IScriptedServerHandle,
} from '@stainlex/conformance';
import { SpecPointerService } from '@stainlex/openapi';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterEach, describe, expect, it } from 'vitest';

import { createAlertChannel } from '../alert-channel.wiring.js';
import { heartbeatFailedCode } from '../constants/heartbeat.constant.js';
import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import { HeartbeatStatus } from '../enums/heartbeat-status.enum.js';
import type { IApiModelLoader } from '../interfaces/i-api-model-loader.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { IMonitorRunRequest } from '../interfaces/i-monitor-run-request.js';
import type { IMonitorStateStore } from '../ports/monitor-state-store.port.js';
import { FakeClock, FakeTimer } from '../test-support/fake-time.spec-support.js';
import { LoopbackOnlyHttpRequester } from '../test-support/loopback-only.spec-support.js';
import { RefusingScriptSandbox } from '../test-support/refusing-script-sandbox.spec-support.js';
import { SecretSentinelScanner } from '../test-support/secret-sentinel.spec-support.js';
import { AjvCompilingValidatorSource } from './ajv-compiling.validator-source.js';
import { buildCheckFileLoader, writeMonitorDirectory } from './check-file-loader.spec-support.js';
import { CheckRunService } from './check-run.service.js';
import { FileRunHistoryStore } from './file.run-history-store.js';
import { FileRunReportStore } from './file.run-report-store.js';
import { GlobalRandom } from './global.random.js';
import { JsonFileMonitorStateStore } from './json-file.monitor-state-store.js';
import { MonitorRunService } from './monitor-run.service.js';
import { NodeHttpRequester } from './node.http-requester.js';
import { NotificationService } from './notification.service.js';
import { StepExecutorService } from './step-executor.service.js';
import { WebhookSlackNotifier } from './webhook.slack-notifier.js';

const { scriptedServer } = createConformanceModule(
  createSourcePositionsModule().yamlSourceService,
  { run: () => Promise.reject(new Error('this spec runs no driver')) },
);
const stops: Array<() => Promise<void>> = [];
const sentinels = new SecretSentinelScanner(2);
const heartbeatText = 'heartbeat: { url: "{{env.HB_URL}}", failUrl: "{{env.HB_FAIL_URL}}" }\n';
const slackText = 'channels:\n  team: { slack: { webhook: "{{env.HOOK_TEAM}}" }, default: true }\n';

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

/** The answers of the scripted server's routes, by role. */
interface IFixtureAnswers {
  /** The monitored API's statuses, one per run. */
  api: readonly number[];
  /** Slack's statuses. */
  slack: readonly number[];
  /** The heartbeat `url`'s statuses. */
  ok: readonly number[];
}

/** What a spec may change about one run. */
interface IRunOverrides {
  /** Replaces the JSON file state store. */
  stateStore?: IMonitorStateStore;
  /** Where the run keeps its history; none when unset. */
  history?: string;
}

/** One scripted server: the monitored API, Slack and the two heartbeat URLs of the user's service. */
async function startFixture(answers: IFixtureAnswers): Promise<IScriptedServerHandle> {
  const respond = (statuses: readonly number[]): IScriptedRoute['responses'] =>
    statuses.map((status) => ({ action: ScriptedAction.respond, status, rawBody: 'OK' }));
  const handle = await scriptedServer.start([
    { method: 'GET', path: '/svc', responses: respond(answers.api) },
    { method: 'POST', path: '/hooks/team', responses: respond(answers.slack) },
    { method: 'GET', path: `/hb/${sentinels.values[0]}`, responses: respond(answers.ok) },
    { method: 'GET', path: `/hb/${sentinels.values[1]}/fail`, responses: respond([200, 200]) },
  ]);
  stops.push(() => handle.stop());
  return handle;
}

/** A directory with one check of the fixture's `/svc` and the given `config.yml`, if any. */
function writeDirectory(fixture: IScriptedServerHandle, config: string | null): string {
  return writeMonitorDirectory({
    ...(config === null ? {} : { 'config.yml': config }),
    'a.monitor.yml': `name: a\nsteps:\n  - request:\n      method: GET\n      url: ${fixture.origin}/svc\n    assert:\n      - source: status\n        is: equals\n        value: 200\n`,
  });
}

/** One run of the monitor over the directory; the heartbeat URLs carry the sentinels. */
async function runOnce(
  directory: string,
  fixture: IScriptedServerHandle,
  overrides: IRunOverrides = {},
): Promise<IMonitorRunReport> {
  const clock = new FakeClock(new Date('2026-12-22T10:00:00.000Z'));
  const timer = new FakeTimer(clock);
  const sender = new LoopbackOnlyHttpRequester(new NodeHttpRequester(clock));
  const loader: IApiModelLoader = { load: () => Promise.resolve(null) };
  const service = new MonitorRunService(
    buildCheckFileLoader(),
    new CheckRunService(
      new StepExecutorService(sender, timer, new RefusingScriptSandbox(), new SpecPointerService()),
      timer,
      clock,
      '1.2.3',
    ),
    new NotificationService(
      (name, config) =>
        createAlertChannel(name, config, {
          slackNotifier: new WebhookSlackNotifier(sender),
          httpRequester: sender,
          clock,
        }),
      timer,
    ),
    {
      clock,
      httpRequester: sender,
      timer,
      random: new GlobalRandom(),
      stateStore:
        overrides.stateStore ?? new JsonFileMonitorStateStore(new AjvCompilingValidatorSource()),
      createRunHistoryStore: (history): FileRunHistoryStore => new FileRunHistoryStore(history),
      reportStore: new FileRunReportStore(),
      loadApiModel: loader,
      validatorSource: new AjvCompilingValidatorSource(),
    },
  );
  const request: IMonitorRunRequest = {
    checkDirectory: directory,
    statePath: `${directory}/state.json`,
    names: [],
    isDueOnly: false,
    environmentName: null,
    label: null,
    concurrency: 4,
    runnerIntervalMs: null,
    runnerLabel: null,
    isNotifying: true,
    repositoryRoot: directory,
    reportPath: null,
    overlapSkippedByName: new Map(),
    hostTimeLimitMs: null,
    location: 'default',
    history: overrides.history ?? null,
    dashboard: null,
    includesDashboardExcerpts: true,
    environment: {
      HOOK_TEAM: `${fixture.origin}/hooks/team`,
      HB_URL: `${fixture.origin}/hb/${sentinels.values[0]}`,
      HB_FAIL_URL: `${fixture.origin}/hb/${sentinels.values[1]}/fail`,
    },
    buildSource: {
      startDirectory: directory,
      configOverride: null,
      specOverrides: [],
      isVerbose: false,
      allowRemoteRefs: false,
    },
  };
  return service.run(request, new AbortController().signal);
}

/** The heartbeat paths the fixture was asked for, in order, the sentinel replaced by which URL it is. */
function listPings(fixture: IScriptedServerHandle): string[] {
  return fixture
    .listRecordedRequests()
    .filter(({ path }) => path.startsWith('/hb/'))
    .map(({ path }) => (path.endsWith('/fail') ? 'failUrl' : 'url'));
}

/** Every file under a directory, recursively. */
function listFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? listFiles(path) : [path];
  });
}

describe('M17 heartbeat (F48, task 1230)', () => {
  it('m17-heartbeat-acceptance-1: url on a failing API run, failUrl when Slack is down, nothing for an unset heartbeat', async () => {
    const fixture = await startFixture({
      api: [500, 500, 500],
      slack: [200, 500, 500, 500, 500, 500],
      ok: [200],
    });
    const failingApi = await runOnce(writeDirectory(fixture, slackText + heartbeatText), fixture);
    expect(listPings(fixture)).toEqual(['url']);
    expect(failingApi.heartbeat).toEqual({
      status: HeartbeatStatus.pinged,
      url: '{{env.HB_URL}}',
      reason: null,
    });

    const slackDown = await runOnce(writeDirectory(fixture, slackText + heartbeatText), fixture);
    expect(slackDown.deliveries?.some(({ status }) => status === DeliveryStatus.failed)).toBe(true);
    expect(listPings(fixture)).toEqual(['url', 'failUrl']);
    expect(slackDown.heartbeat?.url).toBe('{{env.HB_FAIL_URL}}');

    const unset = await runOnce(writeDirectory(fixture, null), fixture);
    expect(listPings(fixture)).toEqual(['url', 'failUrl']);
    expect(unset).not.toHaveProperty('heartbeat');
    expect(sentinels.scanTexts([JSON.stringify(failingApi), JSON.stringify(slackDown)])).toEqual(
      [],
    );
  });

  it('pings url when a check failed but the monitor is healthy', async () => {
    const fixture = await startFixture({ api: [500], slack: [], ok: [200] });
    const report = await runOnce(writeDirectory(fixture, heartbeatText), fixture);
    expect(report.isFailing).toBe(true);
    expect(listPings(fixture)).toEqual(['url']);
    expect(report.heartbeat?.status).toBe(HeartbeatStatus.pinged);
  });

  it('pings failUrl when the state was unwritable', async () => {
    const fixture = await startFixture({ api: [200], slack: [], ok: [] });
    const stateStore: IMonitorStateStore = {
      read: (path) => new JsonFileMonitorStateStore(new AjvCompilingValidatorSource()).read(path),
      write: () =>
        Promise.resolve({ isWritten: false, problem: 'the disk is full', isConflict: false }),
    };
    const report = await runOnce(writeDirectory(fixture, heartbeatText), fixture, { stateStore });
    expect(report.diagnostics.map(({ code }) => code)).toContain('Monitor/StateUnwritable');
    expect(listPings(fixture)).toEqual(['failUrl']);
    expect(report.heartbeat?.status).toBe(HeartbeatStatus.pinged);
  });

  it('pings nothing and warns nothing when no heartbeat is set', async () => {
    const fixture = await startFixture({ api: [200], slack: [], ok: [] });
    const report = await runOnce(writeDirectory(fixture, slackText), fixture);
    expect(listPings(fixture)).toEqual([]);
    expect(report).not.toHaveProperty('heartbeat');
    expect(report.diagnostics).toEqual([]);
  });

  it('pings nothing when the monitor is impaired and no failUrl is set', async () => {
    const fixture = await startFixture({ api: [500], slack: [500, 500, 500], ok: [] });
    const config = `${slackText}heartbeat: { url: "{{env.HB_URL}}" }\n`;
    const report = await runOnce(writeDirectory(fixture, config), fixture);
    expect(report.deliveries?.some(({ status }) => status === DeliveryStatus.failed)).toBe(true);
    expect(listPings(fixture)).toEqual([]);
    expect(report.heartbeat?.status).toBe(HeartbeatStatus.notConfigured);
  });

  it('keeps the exit code when the ping fails', async () => {
    const fixture = await startFixture({ api: [200], slack: [], ok: [503, 503] });
    const directory = writeDirectory(fixture, heartbeatText);
    const history = join(directory, 'history');
    const report = await runOnce(directory, fixture, { history });
    expect(listPings(fixture)).toEqual(['url', 'url']);
    expect(report.isFailing).toBe(false);
    expect(report.heartbeat).toEqual({
      status: HeartbeatStatus.failed,
      url: '{{env.HB_URL}}',
      reason: 'the heartbeat URL answered HTTP 503',
    });
    expect(report.diagnostics.map(({ code, severity }) => [code, severity])).toEqual([
      [heartbeatFailedCode, 'warning'],
    ]);
    expect(sentinels.scanTexts([JSON.stringify(report)])).toEqual([]);
    expect(listFiles(history).length).toBeGreaterThan(0);
    expect(await sentinels.scanFiles(listFiles(directory))).toEqual([]);
  });

  it('ships no default heartbeat URL', () => {
    const packageRoot = fileURLToPath(new URL('../..', import.meta.url));
    const shipped = [
      ...listFiles(join(packageRoot, 'src')).filter(
        (path) => path.endsWith('.ts') && !path.includes('.spec'),
      ),
      ...listFiles(join(packageRoot, 'templates')),
    ];
    const providerHosts = /hc-ping\.com|healthchecks\.io|betterstack\.com|cronitor\.(?:io|link)/;
    const found = shipped.filter((path) => providerHosts.test(readFileSync(path, 'utf8')));
    expect(found).toEqual([]);
  });
});
