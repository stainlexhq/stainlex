import {
  createConformanceModule,
  ScriptedAction,
  type IScriptedRoute,
  type IScriptedServerHandle,
} from '@stainlex/conformance';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { Ajv } from 'ajv';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { SpecPointerService } from '@stainlex/openapi';

import { runnerLabels } from '../constants/monitor-run-links.constant.js';
import { AlertChannelKind } from '../enums/alert-channel-kind.enum.js';
import { AlertEventKind } from '../enums/alert-event-kind.enum.js';
import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorNotificationStatus } from '../enums/monitor-notification-status.enum.js';
import { MonitorLocationInvalidException } from '../exceptions/monitor-location-invalid.exception.js';
import type { IApiModelLoader } from '../interfaces/i-api-model-loader.js';
import type { IMonitorApiModel } from '../interfaces/i-monitor-api-model.js';
import type { IMonitorHttpExchange } from '../interfaces/i-monitor-http-exchange.js';
import type { IMonitorHttpRequest } from '../interfaces/i-monitor-http-request.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { IMonitorRunRequest } from '../interfaces/i-monitor-run-request.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { IMonitorStateRead } from '../interfaces/i-monitor-state-read.js';
import type { IMonitorStateWriteOutcome } from '../interfaces/i-monitor-state-write-outcome.js';
import type { IHttpRequester } from '../ports/http-requester.port.js';
import type { IMonitorStateStore } from '../ports/monitor-state-store.port.js';
import type { IAlertClaimStore } from '../ports/alert-claim-store.port.js';
import type { IRunHistoryStore } from '../ports/run-history-store.port.js';
import { monitorRunReportSchema } from '../schemas/monitor-run-report.schema.js';
import { FakeClock, FakeTimer } from '../test-support/fake-time.spec-support.js';
import { LoopbackOnlyHttpRequester } from '../test-support/loopback-only.spec-support.js';
import { AjvCompilingValidatorSource } from './ajv-compiling.validator-source.js';
import { buildCheckFileLoader, writeMonitorDirectory } from './check-file-loader.spec-support.js';
import { CheckRunService } from './check-run.service.js';
import { FileRunHistoryStore } from './file.run-history-store.js';
import { FileRunReportStore } from './file.run-report-store.js';
import { MonitorRunService } from './monitor-run.service.js';
import { JsonFileMonitorStateStore } from './json-file.monitor-state-store.js';
import { GlobalRandom } from './global.random.js';
import { NodeHttpRequester } from './node.http-requester.js';
import { NotificationService } from './notification.service.js';
import { createAlertChannel } from '../alert-channel.wiring.js';
import { WebhookSlackNotifier } from './webhook.slack-notifier.js';
import { buildCardsApiModel } from './operation-model.spec-support.js';
import { StepExecutorService } from './step-executor.service.js';
import { RefusingScriptSandbox } from '../test-support/refusing-script-sandbox.spec-support.js';

const { scriptedServer } = createConformanceModule(
  createSourcePositionsModule().yamlSourceService,
  { run: () => Promise.reject(new Error('this spec runs no driver')) },
);
const stops: Array<() => Promise<void>> = [];
const reportValidator = new Ajv({ allErrors: true, allowUnionTypes: true }).compile(
  monitorRunReportSchema,
);
let cardsModel: IMonitorApiModel;

beforeAll(async () => {
  cardsModel = await buildCardsApiModel();
});

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

/** Counts how often the SDK model is loaded, and answers with the model given. */
class CountingApiModelLoader implements IApiModelLoader {
  loads = 0;

  constructor(private readonly apiModel: IMonitorApiModel | null) {}

  load(): Promise<IMonitorApiModel | null> {
    this.loads += 1;
    return Promise.resolve(this.apiModel);
  }
}

/** Records the most requests in flight at once, holding each one for a few event-loop turns. */
class ConcurrencyProbe implements IHttpRequester {
  inFlight = 0;

  maxInFlight = 0;

  constructor(private readonly inner: IHttpRequester) {}

  async send(request: IMonitorHttpRequest, signal: AbortSignal): Promise<IMonitorHttpExchange> {
    this.inFlight += 1;
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    try {
      return await this.inner.send(request, signal);
    } finally {
      this.inFlight -= 1;
    }
  }
}

/** What a spec changes in the run: the HTTP requester, the state store and request fields. */
interface IRunMonitorOverrides {
  requester?: IHttpRequester;
  stateStore?: IMonitorStateStore;
  request?: Partial<IMonitorRunRequest>;
  createRunHistoryStore?: (history: string) => IRunHistoryStore & IAlertClaimStore;
}

/** A file history store that refuses every run record. */
class RecordRefusingHistoryStore extends FileRunHistoryStore {
  override writeRecord(): Promise<IMonitorStateWriteOutcome> {
    return Promise.resolve({ isWritten: false, problem: 'the disk is full', isConflict: false });
  }
}

/** Every file under a directory, as paths relative to it with `/` separators, sorted. */
function listRelativeFiles(directory: string): string[] {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(directory, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort();
}

/** The JSON file store's reads with a revision, and a write that answers with the outcome given, recording it. */
class AnsweringStateStore implements IMonitorStateStore {
  readonly writtenRevisions: Array<string | null> = [];

  private readonly inner = new JsonFileMonitorStateStore(new AjvCompilingValidatorSource());

  constructor(private readonly outcome: IMonitorStateWriteOutcome) {}

  async read(path: string): Promise<IMonitorStateRead> {
    return { ...(await this.inner.read(path)), revision: 'generation-7' };
  }

  write(
    _path: string,
    _state: IMonitorState,
    revision: string | null,
  ): Promise<IMonitorStateWriteOutcome> {
    this.writtenRevisions.push(revision);
    return Promise.resolve(this.outcome);
  }
}

/** A store whose read answers with a problem, and which counts the writes it is asked for. */
class UnreadableStateStore implements IMonitorStateStore {
  writes = 0;

  /** @param isAccessFailure - `true` when the store could not be reached, `false` for invalid content. */
  constructor(private readonly isAccessFailure: boolean) {}

  read(_path: string): Promise<IMonitorStateRead> {
    return Promise.resolve({
      state: { schemaVersion: 1, checks: [] },
      problem: 'the bucket answered 503',
      revision: null,
      isAccessFailure: this.isAccessFailure,
    });
  }

  write(): Promise<IMonitorStateWriteOutcome> {
    this.writes += 1;
    return Promise.resolve({ isWritten: true, problem: null, isConflict: false });
  }
}

/** Starts a scripted server on the routes given. */
async function startServer(routes: IScriptedRoute[]): Promise<IScriptedServerHandle> {
  const handle = await scriptedServer.start(routes);
  stops.push(() => handle.stop());
  return handle;
}

/** A GET route answering `count` times with `status`, each after `delayMs`. */
function routeOf(path: string, status: number, count: number, delayMs = 0): IScriptedRoute {
  return {
    method: 'GET',
    path,
    responses: Array.from({ length: count }, () => ({
      action: ScriptedAction.delayHeaders,
      status,
      delayMs,
      body: { id: 'c1' },
    })),
  };
}

/** A check that requests one URL and asserts a 200. */
function requestCheck(name: string, url: string): string {
  return [
    `name: ${name}`,
    'steps:',
    '  - request:',
    '      method: GET',
    `      url: ${url}`,
    '    assert:',
    '      - source: status',
    '        is: equals',
    '        value: 200',
    '',
  ].join('\n');
}

/** A check that calls `cards.retrieve` in the `local` environment. */
function callCheck(name: string): string {
  return [
    `name: ${name}`,
    'environment: local',
    'steps:',
    '  - call: cards.retrieve',
    '    with:',
    '      card_id: c1',
    '',
  ].join('\n');
}

/** Runs the service over a directory and checks the report against the run report schema. */
async function runMonitor(
  directory: string,
  environment: Readonly<Record<string, string>>,
  loader: IApiModelLoader,
  overrides: IRunMonitorOverrides = {},
): Promise<IMonitorRunReport> {
  const clock = new FakeClock();
  const timer = new FakeTimer(clock);
  const sender = overrides.requester ?? new LoopbackOnlyHttpRequester(new NodeHttpRequester(clock));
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
      reportStore: new FileRunReportStore(),
      createRunHistoryStore:
        overrides.createRunHistoryStore ??
        ((history): FileRunHistoryStore => new FileRunHistoryStore(history)),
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
    isNotifying: false,
    repositoryRoot: directory,
    reportPath: null,
    overlapSkippedByName: new Map(),
    hostTimeLimitMs: null,
    location: 'default',
    history: null,
    dashboard: null,
    includesDashboardExcerpts: true,
    environment,
    buildSource: {
      startDirectory: directory,
      configOverride: null,
      specOverrides: [],
      isVerbose: false,
      allowRemoteRefs: false,
    },
    ...overrides.request,
  };
  const report = await service.run(request, new AbortController().signal);
  expect(reportValidator(report), JSON.stringify(reportValidator.errors)).toBe(true);
  return report;
}

describe('MonitorRunService (F48, task 936)', () => {
  it('stamps the report with the run id and the location, and refuses a bad location', async () => {
    const directory = writeMonitorDirectory({});
    const report = await runMonitor(directory, {}, new CountingApiModelLoader(null), {
      request: { location: 'eu-west' },
    });
    expect(report.location).toBe('eu-west');
    expect(report.runId).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/u);
    await expect(
      runMonitor(directory, {}, new CountingApiModelLoader(null), {
        request: { location: 'EU West' },
      }),
    ).rejects.toThrow(MonitorLocationInvalidException);
  });

  it('skips a check whose env var is unset and fails the run', async () => {
    const handle = await startServer([routeOf('/ok', 200, 1)]);
    const directory = writeMonitorDirectory({
      'keyed.monitor.yml': requestCheck('keyed', `${handle.origin}/ok?key={{env.API_KEY}}`),
      'open.monitor.yml': requestCheck('open', `${handle.origin}/ok`),
    });
    const report = await runMonitor(directory, {}, new CountingApiModelLoader(null));
    expect(report.checks.map(({ name, status }) => [name, status])).toEqual([
      ['keyed', MonitorCheckStatus.skipped],
      ['open', MonitorCheckStatus.passed],
    ]);
    expect(report.diagnostics.map(({ code }) => code)).toEqual([
      'Monitor/EnvironmentVariableMissing',
    ]);
    expect(report.diagnostics[0]?.message).toContain('{{env.API_KEY}}');
    expect(report.isFailing).toBe(true);
    expect(handle.listRecordedRequests()).toHaveLength(1);
  });

  it('loads the API model once for three call checks', async () => {
    const handle = await startServer([routeOf('/cards/c1', 200, 3)]);
    const token = 'tok-run-secret-value-1';
    const directory = writeMonitorDirectory({
      'environments.yml': ['environments:', '  local:', `    baseUrl: ${handle.origin}`, ''].join(
        '\n',
      ),
      'one.monitor.yml': callCheck('one'),
      'two.monitor.yml': callCheck('two'),
      'three.monitor.yml': callCheck('three'),
    });
    const loader = new CountingApiModelLoader(cardsModel);
    const report = await runMonitor(directory, { CARDS_TOKEN: token }, loader);
    expect(loader.loads).toBe(1);
    expect(report.checks.map(({ status }) => status)).toEqual([
      MonitorCheckStatus.passed,
      MonitorCheckStatus.passed,
      MonitorCheckStatus.passed,
    ]);
    expect(JSON.stringify(report)).not.toContain(token);
  });

  it('skips call checks with Monitor/ApiModelUnavailable when the model cannot be built', async () => {
    const directory = writeMonitorDirectory({ 'one.monitor.yml': callCheck('one') });
    const report = await runMonitor(directory, {}, new CountingApiModelLoader(null));
    expect(report.checks[0]?.status).toBe(MonitorCheckStatus.skipped);
    expect(report.diagnostics.map(({ code }) => code)).toEqual(['Monitor/ApiModelUnavailable']);
  });

  it('skips a path-only check with Monitor/ApiModelUnavailable when the spec base URL cannot be built', async () => {
    const directory = writeMonitorDirectory({
      'paths.monitor.yml': [
        'name: paths',
        'steps:',
        '  - request: { method: GET, path: /cards }',
        '',
      ].join('\n'),
    });
    const loader = new CountingApiModelLoader(null);
    const report = await runMonitor(directory, {}, loader);
    expect(loader.loads).toBe(1);
    expect(report.checks[0]?.status).toBe(MonitorCheckStatus.skipped);
    expect(report.diagnostics.map(({ code }) => code)).toEqual(['Monitor/ApiModelUnavailable']);
  });

  it('pre-flights and redacts the env refs of the environment headers', async () => {
    const token = 'tok-env-header-secret-1';
    const handle = await startServer([
      {
        method: 'GET',
        path: '/echo',
        responses: [
          { action: ScriptedAction.respond, status: 500, body: { echoed: `Bearer ${token}` } },
        ],
      },
    ]);
    const environments = [
      'environments:',
      '  local:',
      '    headers:',
      '      Authorization: "Bearer {{env.API_TOKEN}}"',
      '',
    ].join('\n');
    const check = requestCheck('echo', `${handle.origin}/echo`).replace(
      'steps:',
      'environment: local\nsteps:',
    );
    const directory = writeMonitorDirectory({
      'environments.yml': environments,
      'echo.monitor.yml': check,
    });
    const report = await runMonitor(
      directory,
      { API_TOKEN: token },
      new CountingApiModelLoader(null),
    );
    expect(handle.listRecordedRequests()[0]?.headers.authorization).toBe(`Bearer ${token}`);
    expect(report.checks[0]?.status).toBe(MonitorCheckStatus.failed);
    expect(JSON.stringify(report)).not.toContain(token);
    expect(JSON.stringify(report)).toContain('{{env.API_TOKEN}}');
    const unset = await runMonitor(directory, {}, new CountingApiModelLoader(null));
    expect(unset.checks[0]?.status).toBe(MonitorCheckStatus.skipped);
    expect(unset.diagnostics.map(({ code }) => code)).toEqual([
      'Monitor/EnvironmentVariableMissing',
    ]);
    expect(unset.diagnostics[0]?.message).toContain('{{env.API_TOKEN}}');
  });

  it('resolves and redacts an env ref in an environment variable', async () => {
    const token = 'tok-env-variable-secret';
    const handle = await startServer([routeOf('/ok', 500, 1)]);
    const environments = [
      'environments:',
      '  local:',
      '    variables:',
      '      key: "{{env.RS_KEY}}"',
      '',
    ].join('\n');
    const check = requestCheck('keyed', `${handle.origin}/ok?k={{key}}`).replace(
      'steps:',
      'environment: local\nsteps:',
    );
    const directory = writeMonitorDirectory({
      'environments.yml': environments,
      'keyed.monitor.yml': check,
    });
    const report = await runMonitor(directory, { RS_KEY: token }, new CountingApiModelLoader(null));
    expect(handle.listRecordedRequests()[0]?.rawQuery).toBe(`k=${token}`);
    expect(report.checks[0]?.steps[0]?.request?.url).toContain('k={{env.RS_KEY}}');
    expect(JSON.stringify(report)).not.toContain(token);
  });

  it('never loads the API model for request-only checks', async () => {
    const handle = await startServer([routeOf('/ok', 200, 2)]);
    const directory = writeMonitorDirectory({
      'a.monitor.yml': requestCheck('a', `${handle.origin}/ok`),
      'b.monitor.yml': requestCheck('b', `${handle.origin}/ok`),
    });
    const loader = new CountingApiModelLoader(cardsModel);
    const report = await runMonitor(directory, {}, loader);
    expect(loader.loads).toBe(0);
    expect(report.isFailing).toBe(false);
  });

  it('runs at most four checks at once', async () => {
    const handle = await startServer([routeOf('/slow', 200, 7, 40)]);
    const files = Object.fromEntries(
      Array.from({ length: 7 }, (_, index) => [
        `c${index}.monitor.yml`,
        requestCheck(`c${index}`, `${handle.origin}/slow`),
      ]),
    );
    const probe = new ConcurrencyProbe(
      new LoopbackOnlyHttpRequester(new NodeHttpRequester(new FakeClock())),
    );
    const report = await runMonitor(
      writeMonitorDirectory(files),
      {},
      new CountingApiModelLoader(null),
      { requester: probe },
    );
    expect(probe.maxInFlight).toBe(4);
    expect(report.checks.map(({ name }) => name)).toEqual([
      'c0',
      'c1',
      'c2',
      'c3',
      'c4',
      'c5',
      'c6',
    ]);
  });

  it('validates every report against the run report schema', async () => {
    const handle = await startServer([routeOf('/ok', 200, 1), routeOf('/broken', 500, 1)]);
    const directory = writeMonitorDirectory({
      'passing.monitor.yml': requestCheck('passing', `${handle.origin}/ok`),
      'failing.monitor.yml': requestCheck('failing', `${handle.origin}/broken`),
      'skipped.monitor.yml': requestCheck('skipped', `${handle.origin}/ok?k={{env.UNSET}}`),
      'broken.monitor.yml': 'name: [not valid\n',
    });
    const report = await runMonitor(directory, {}, new CountingApiModelLoader(null));
    expect(report.checks.map(({ status }) => status)).toEqual([
      MonitorCheckStatus.failed,
      MonitorCheckStatus.passed,
      MonitorCheckStatus.skipped,
    ]);
    expect(report.isFailing).toBe(true);
  });

  it('writes a report on a run that sent no message', async () => {
    const handle = await startServer([routeOf('/ok', 200, 1)]);
    const directory = writeMonitorDirectory({
      'open.monitor.yml': requestCheck('open', `${handle.origin}/ok`),
    });
    const reportPath = join(directory, 'reports', 'run.html');
    const report = await runMonitor(directory, {}, new CountingApiModelLoader(null), {
      request: { reportPath },
    });

    expect(report.notifications).toEqual([]);
    expect(readFileSync(reportPath, 'utf8')).toContain('<title>Monitor run: monitor</title>');
  });

  it('raises StateUnwritable and keeps the report when the state write fails', async () => {
    const handle = await startServer([routeOf('/ok', 200, 1)]);
    const directory = writeMonitorDirectory({
      'open.monitor.yml': requestCheck('open', `${handle.origin}/ok`),
    });
    const reportPath = join(directory, 'run.html');
    const stateStore = new AnsweringStateStore({
      isWritten: false,
      problem: 'the bucket refused the write',
      isConflict: false,
    });
    const report = await runMonitor(directory, {}, new CountingApiModelLoader(null), {
      stateStore,
      request: { reportPath },
    });

    expect(report.diagnostics.map(({ code, severity }) => [code, severity])).toEqual([
      ['Monitor/StateUnwritable', 'error'],
    ]);
    expect(report.diagnostics[0]?.message).toContain('the bucket refused the write');
    expect(report.checks[0]?.status).toBe(MonitorCheckStatus.passed);
    expect(readFileSync(reportPath, 'utf8')).toContain('Monitor/StateUnwritable');
  });

  it('raises StateConflict on a conflict outcome', async () => {
    const handle = await startServer([routeOf('/ok', 200, 1)]);
    const directory = writeMonitorDirectory({
      'open.monitor.yml': requestCheck('open', `${handle.origin}/ok`),
    });
    const stateStore = new AnsweringStateStore({
      isWritten: false,
      problem: 'the generation changed',
      isConflict: true,
    });
    const report = await runMonitor(directory, {}, new CountingApiModelLoader(null), {
      stateStore,
    });

    expect(stateStore.writtenRevisions).toEqual(['generation-7']);
    expect(report.diagnostics.map(({ code, severity }) => [code, severity])).toEqual([
      ['Monitor/StateConflict', 'warning'],
    ]);
    expect(existsSync(join(directory, 'state.json'))).toBe(false);
  });

  it('writes no state when the store could not be read, so the stored state is not overwritten with an empty one', async () => {
    const handle = await startServer([routeOf('/ok', 200, 1)]);
    const directory = writeMonitorDirectory({
      'open.monitor.yml': requestCheck('open', `${handle.origin}/ok`),
    });
    const stateStore = new UnreadableStateStore(true);
    const report = await runMonitor(directory, {}, new CountingApiModelLoader(null), {
      stateStore,
    });

    expect(stateStore.writes).toBe(0);
    expect(report.diagnostics.map(({ code }) => code)).toEqual(['Monitor/StateUnreadable']);
    expect(report.notifications).toEqual([]);
    expect(report.checks[0]?.status).toBe(MonitorCheckStatus.passed);
  });

  it('overwrites a state whose content is invalid, as before', async () => {
    const handle = await startServer([routeOf('/ok', 200, 1)]);
    const directory = writeMonitorDirectory({
      'open.monitor.yml': requestCheck('open', `${handle.origin}/ok`),
    });
    const stateStore = new UnreadableStateStore(false);
    const report = await runMonitor(directory, {}, new CountingApiModelLoader(null), {
      stateStore,
    });

    expect(stateStore.writes).toBe(1);
    expect(report.diagnostics.map(({ code }) => code)).toEqual(['Monitor/StateUnreadable']);
  });

  it('labels the runner from runnerLabel', async () => {
    const handle = await startServer([routeOf('/ok', 200, 1)]);
    const directory = writeMonitorDirectory({
      'open.monitor.yml': requestCheck('open', `${handle.origin}/ok`),
    });
    const reportPath = join(directory, 'run.html');
    await runMonitor(directory, { GITHUB_ACTIONS: 'true' }, new CountingApiModelLoader(null), {
      request: { reportPath, runnerLabel: runnerLabels.awsLambda },
    });

    const html = readFileSync(reportPath, 'utf8');
    expect(html).toContain('AWS Lambda');
    expect(html).not.toContain(runnerLabels.github);
  });

  it('fills notifications exactly as before for a Slack-only run', async () => {
    const handle = await startServer([
      routeOf('/ok', 200, 1),
      {
        method: 'POST',
        path: '/hooks/a',
        responses: [{ action: ScriptedAction.respond, status: 200, rawBody: 'ok' }],
      },
    ]);
    const directory = writeMonitorDirectory({
      'open.monitor.yml': requestCheck('open', `${handle.origin}/ok`).replace(
        'steps:',
        ['notify: every-run', 'slack: { webhook: "{{env.HOOK_A}}" }', 'steps:'].join('\n'),
      ),
    });
    const report = await runMonitor(
      directory,
      { HOOK_A: `${handle.origin}/hooks/a` },
      new CountingApiModelLoader(null),
      { request: { isNotifying: true } },
    );

    expect(report.notifications).toEqual([
      { webhook: '{{env.HOOK_A}}', status: MonitorNotificationStatus.sent, reason: null },
    ]);
    expect(report.deliveries).toEqual([
      {
        channel: '{{env.HOOK_A}}',
        kind: AlertChannelKind.slack,
        event: AlertEventKind.run,
        checks: ['open'],
        status: DeliveryStatus.sent,
        attempts: 1,
        httpStatus: 200,
        reason: null,
        claimedBy: null,
      },
    ]);
    expect(report.isFailing).toBe(false);
  });
});

describe('MonitorRunService run history (F48 M17, task 1210)', () => {
  it('writes a record and a summary through the file store when the run names a history directory', async () => {
    const handle = await startServer([routeOf('/ok', 200, 1)]);
    const directory = writeMonitorDirectory({
      'open.monitor.yml': requestCheck('open', `${handle.origin}/ok`),
    });
    const history = join(directory, 'run-history');
    const report = await runMonitor(directory, {}, new CountingApiModelLoader(null), {
      request: { history },
    });
    const files = listRelativeFiles(history);
    expect(files).toHaveLength(4);
    expect(files[0]).toBe(`history/days/default/${report.startedAt.slice(0, 10)}.json`);
    expect(files[1]).toBe('history/feed/default.json');
    expect(files[2]?.startsWith(`history/runs/default/${report.startedAt.slice(0, 10)}/`)).toBe(
      true,
    );
    expect(files[2]?.endsWith(`-${report.runId ?? 'no-run-id'}.json`)).toBe(true);
    expect(files[3]).toBe('history/summary/default.json');
    const summary = await new FileRunHistoryStore(history).readSummary('default');
    expect(summary.summary?.checks.map((check) => check.name)).toEqual(['open']);
    expect(report.diagnostics).toEqual([]);
  });

  it('writes no history and builds no store when the run names none', async () => {
    const handle = await startServer([routeOf('/ok', 200, 1)]);
    const directory = writeMonitorDirectory({
      'open.monitor.yml': requestCheck('open', `${handle.origin}/ok`),
    });
    const histories: string[] = [];
    await runMonitor(directory, {}, new CountingApiModelLoader(null), {
      createRunHistoryStore: (history) => {
        histories.push(history);
        return new FileRunHistoryStore(history);
      },
    });
    expect(histories).toEqual([]);
    expect(existsSync(join(directory, 'history'))).toBe(false);
  });

  it('warns and keeps the run when the history store cannot be built, and the HTML report names it', async () => {
    const handle = await startServer([routeOf('/ok', 200, 1)]);
    const directory = writeMonitorDirectory({
      'open.monitor.yml': requestCheck('open', `${handle.origin}/ok`),
    });
    const reportPath = join(directory, 'report.html');
    const report = await runMonitor(directory, {}, new CountingApiModelLoader(null), {
      request: { history: 'not-a-store', reportPath },
      createRunHistoryStore: (): IRunHistoryStore & IAlertClaimStore => {
        throw new Error('not an s3:// location');
      },
    });
    expect(report.checks.map(({ status }) => status)).toEqual([MonitorCheckStatus.passed]);
    expect(
      report.diagnostics.map(({ code, severity, message }) => [code, severity, message]),
    ).toEqual([
      [
        'Monitor/HistoryUnwritable',
        'warning',
        'The run history store cannot be built: not an s3:// location.',
      ],
    ]);
    expect(report.isFailing).toBe(false);
    expect(existsSync(`${directory}/state.json`)).toBe(true);
    expect(readFileSync(reportPath, 'utf8')).toContain('Monitor/HistoryUnwritable');
  });

  it('rebuilds the dashboard after the run and keeps the run when it cannot', async () => {
    const handle = await startServer([routeOf('/ok', 200, 2)]);
    const directory = writeMonitorDirectory({
      'open.monitor.yml': requestCheck('open', `${handle.origin}/ok`),
    });
    const history = join(directory, 'run-history');
    const dashboard = join(directory, 'site');
    const written = await runMonitor(directory, {}, new CountingApiModelLoader(null), {
      request: { history, dashboard },
    });
    expect(listRelativeFiles(dashboard)).toEqual(['checks/open.html', 'index.html']);
    expect(readFileSync(join(dashboard, 'index.html'), 'utf8')).toContain('open');
    expect(written.diagnostics).toEqual([]);
    const blocker = join(directory, 'blocker');
    writeFileSync(blocker, 'a file, not a directory');
    const refused = await runMonitor(directory, {}, new CountingApiModelLoader(null), {
      request: { history, dashboard: join(blocker, 'site') },
    });
    expect(refused.checks.map(({ status }) => status)).toEqual([MonitorCheckStatus.passed]);
    expect(refused.diagnostics.map(({ code, severity }) => [code, severity])).toEqual([
      ['Monitor/DashboardUnwritable', 'warning'],
    ]);
    expect(refused.isFailing).toBe(false);
  });

  it('leaves response excerpts out of the rebuilt dashboard when the request says so', async () => {
    const handle = await startServer([routeOf('/bad', 500, 2)]);
    const directory = writeMonitorDirectory({
      'bad.monitor.yml': requestCheck('bad', `${handle.origin}/bad`),
    });
    const pagesOf = (site: string): string =>
      listRelativeFiles(site)
        .map((file) => readFileSync(join(site, file), 'utf8'))
        .join('');
    const shown = join(directory, 'shown');
    await runMonitor(directory, {}, new CountingApiModelLoader(null), {
      request: { history: join(directory, 'shown-history'), dashboard: shown },
    });
    expect(pagesOf(shown)).toContain('Response excerpt');
    const hidden = join(directory, 'hidden');
    await runMonitor(directory, {}, new CountingApiModelLoader(null), {
      request: {
        history: join(directory, 'hidden-history'),
        dashboard: hidden,
        includesDashboardExcerpts: false,
      },
    });
    expect(pagesOf(hidden)).not.toContain('Response excerpt');
  });

  it('writes no dashboard without the flag', async () => {
    const handle = await startServer([routeOf('/ok', 200, 1)]);
    const directory = writeMonitorDirectory({
      'open.monitor.yml': requestCheck('open', `${handle.origin}/ok`),
    });
    const history = join(directory, 'run-history');
    await runMonitor(directory, {}, new CountingApiModelLoader(null), { request: { history } });
    expect(listRelativeFiles(directory).some((file) => file.endsWith('index.html'))).toBe(false);
    const noHistory = join(directory, 'site');
    await runMonitor(directory, {}, new CountingApiModelLoader(null), {
      request: { dashboard: noHistory },
    });
    expect(existsSync(noHistory)).toBe(false);
  });

  it('moves the days of an old summary into daily files, and tells the dashboard config.yml history.keepDays', async () => {
    const handle = await startServer([routeOf('/ok', 200, 1)]);
    const directory = writeMonitorDirectory({
      'config.yml': 'history: { keepDays: 1 }\n',
      'open.monitor.yml': requestCheck('open', `${handle.origin}/ok`),
    });
    const history = join(directory, 'run-history');
    const store = new FileRunHistoryStore(history);
    await store.writeSummary(
      {
        schemaVersion: 1,
        location: 'default',
        updatedAt: '2025-12-30T00:00:00.000Z',
        checks: [
          {
            name: 'open',
            recent: [],
            days: [
              {
                date: '2025-12-30',
                runs: 1,
                failures: 0,
                missedRuns: 0,
                latencyBuckets: Array.from({ length: 16 }, () => 0),
              },
            ],
            lastFailure: null,
            openClaim: null,
          },
        ],
      },
      null,
    );
    const report = await runMonitor(directory, {}, new CountingApiModelLoader(null), {
      request: { history },
    });
    const summary = await store.readSummary('default');
    expect(summary.summary).toMatchObject({ keepDays: 1, checks: [{ name: 'open', days: [] }] });
    const days = await store.readDays('default', '2025-01-01', '9999-12-31');
    expect(days.map(({ date }) => date)).toEqual(['2025-12-30', report.startedAt.slice(0, 10)]);
    expect(days[0]?.day?.checks.open).toMatchObject({ passed: 0, failed: 0, skipped: 1 });
  });

  it('warns and keeps the run when the record cannot be written', async () => {
    const handle = await startServer([routeOf('/ok', 200, 1)]);
    const directory = writeMonitorDirectory({
      'open.monitor.yml': requestCheck('open', `${handle.origin}/ok`),
    });
    const report = await runMonitor(directory, {}, new CountingApiModelLoader(null), {
      request: { history: join(directory, 'run-history') },
      createRunHistoryStore: (history) => new RecordRefusingHistoryStore(history),
    });
    expect(report.checks.map(({ status }) => status)).toEqual([MonitorCheckStatus.passed]);
    expect(report.diagnostics.map(({ code, severity }) => [code, severity])).toEqual([
      ['Monitor/HistoryUnwritable', 'warning'],
    ]);
    expect(report.diagnostics[0]?.message).toContain('the disk is full');
    expect(report.isFailing).toBe(false);
    expect(existsSync(`${directory}/state.json`)).toBe(true);
  });
});
