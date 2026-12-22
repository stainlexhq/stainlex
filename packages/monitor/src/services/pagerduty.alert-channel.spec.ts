import {
  createConformanceModule,
  ScriptedAction,
  type IScriptedRoute,
  type IScriptedServerHandle,
} from '@stainlex/conformance';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { SpecPointerService } from '@stainlex/openapi';
import { readFileSync, writeFileSync } from 'node:fs';

import { afterEach, describe, expect, it } from 'vitest';

import { AlertChannelKind } from '../enums/alert-channel-kind.enum.js';
import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import type { IApiModelLoader } from '../interfaces/i-api-model-loader.js';
import type { IPagerDutyEvent } from '../interfaces/i-pagerduty-event.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { IMonitorRunRequest } from '../interfaces/i-monitor-run-request.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { IRunHistoryStore } from '../ports/run-history-store.port.js';
import { FileRunHistoryStore } from './file.run-history-store.js';
import { FakeClock, FakeTimer } from '../test-support/fake-time.spec-support.js';
import { LoopbackOnlyHttpRequester } from '../test-support/loopback-only.spec-support.js';
import { RefusingScriptSandbox } from '../test-support/refusing-script-sandbox.spec-support.js';
import { SecretSentinelScanner } from '../test-support/secret-sentinel.spec-support.js';
import { AjvCompilingValidatorSource } from './ajv-compiling.validator-source.js';
import { buildCheckFileLoader, writeMonitorDirectory } from './check-file-loader.spec-support.js';
import { CheckRunService } from './check-run.service.js';
import { FileRunReportStore } from './file.run-report-store.js';
import { GlobalRandom } from './global.random.js';
import { JsonFileMonitorStateStore } from './json-file.monitor-state-store.js';
import { MonitorRunService } from './monitor-run.service.js';
import { NodeHttpRequester } from './node.http-requester.js';
import { NotificationService } from './notification.service.js';
import { PagerDutyAlertChannel } from './pagerduty.alert-channel.js';
import { StepExecutorService } from './step-executor.service.js';
import { WebhookSlackNotifier } from './webhook.slack-notifier.js';
import { createAlertChannel } from '../alert-channel.wiring.js';

const { scriptedServer } = createConformanceModule(
  createSourcePositionsModule().yamlSourceService,
  { run: () => Promise.reject(new Error('this spec runs no driver')) },
);
const stops: Array<() => Promise<void>> = [];
const routingKey = 'pd-routing-key-0123456789abcdef';
const sentinels = new SecretSentinelScanner();
const [otherSecret = ''] = sentinels.values;
const configText =
  'channels:\n  oncall: { pagerduty: { routingKey: "{{env.PD_KEY}}", dedupKeyPrefix: stx }, default: true }\n';

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

/** One answer of a scripted route. */
interface IAnswer {
  status: number;
}

/** One scripted server holding the monitored API (`/svc`, one answer per run) and the PagerDuty fake (`/v2/enqueue`). */
async function startFixture(
  apiAnswers: readonly IAnswer[],
  pagerDutyAnswers: readonly IAnswer[],
): Promise<IScriptedServerHandle> {
  const respond = (answers: readonly IAnswer[]): IScriptedRoute['responses'] =>
    answers.map(({ status }) => ({ action: ScriptedAction.respond, status, rawBody: '{}' }));
  const handle = await scriptedServer.start([
    { method: 'GET', path: '/svc', responses: respond(apiAnswers) },
    { method: 'POST', path: '/v2/enqueue', responses: respond(pagerDutyAnswers) },
    { method: 'POST', path: '/hooks/team', responses: respond(Array(10).fill({ status: 200 })) },
  ]);
  stops.push(() => handle.stop());
  return handle;
}

/** A check that requests `/svc` and asserts a 200; `extra` is YAML before its steps. */
function serviceCheck(name: string, origin: string, extra = ''): string {
  return `name: ${name}\n${extra}steps:\n  - request:\n      method: GET\n      url: ${origin}/svc\n    assert:\n      - source: status\n        is: equals\n        value: 200\n`;
}

/** Runs the monitor once over the directory, with PagerDuty events posted to the fake. */
async function runOnce(
  directory: string,
  fixture: IScriptedServerHandle,
  environment: Readonly<Record<string, string>>,
  timer: FakeTimer = new FakeTimer(new FakeClock()),
): Promise<IMonitorRunReport> {
  const clock = new FakeClock();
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
        config.pagerduty === undefined
          ? createAlertChannel(name, config, {
              slackNotifier: new WebhookSlackNotifier(sender),
              httpRequester: sender,
              clock,
            })
          : new PagerDutyAlertChannel(
              name,
              config.pagerduty,
              sender,
              `${fixture.origin}/v2/enqueue`,
            ),
      timer,
    ),
    {
      clock,
      httpRequester: sender,
      random: new GlobalRandom(),
      stateStore: new JsonFileMonitorStateStore(new AjvCompilingValidatorSource()),
      createRunHistoryStore: (history): IRunHistoryStore => new FileRunHistoryStore(history),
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
    runnerIntervalMs: null,
    runnerLabel: null,
    isNotifying: true,
    repositoryRoot: directory,
    reportPath: null,
    overlapSkippedByName: new Map(),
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
  };
  return service.run(request, new AbortController().signal);
}

/** The state file the last run wrote. */
function readState(directory: string): IMonitorState {
  return JSON.parse(readFileSync(`${directory}/state.json`, 'utf8')) as IMonitorState;
}

/** The bodies PagerDuty received, parsed. */
function postedBodies(fixture: IScriptedServerHandle): IPagerDutyEvent[] {
  return fixture
    .listRecordedRequests()
    .filter(({ path }) => path === '/v2/enqueue')
    .map(({ body }) => JSON.parse(body) as IPagerDutyEvent);
}

const environment = { PD_KEY: routingKey };

describe('PagerDutyAlertChannel (F48, M17 task 1221)', () => {
  it('sends one trigger on the first failure and none on the second', async () => {
    const fixture = await startFixture(
      [{ status: 500 }, { status: 500 }],
      [{ status: 202 }, { status: 202 }],
    );
    const directory = writeMonitorDirectory({
      'config.yml': configText,
      'a.monitor.yml': serviceCheck('a', fixture.origin),
    });
    const first = await runOnce(directory, fixture, environment);
    const second = await runOnce(directory, fixture, environment);

    expect(postedBodies(fixture)).toHaveLength(1);
    expect(postedBodies(fixture)[0]).toMatchObject({
      routing_key: routingKey,
      event_action: 'trigger',
      dedup_key: 'stx/a',
    });
    expect(first.deliveries?.map(({ kind, event, status }) => [kind, event, status])).toEqual([
      [AlertChannelKind.pagerduty, 'trigger', DeliveryStatus.sent],
    ]);
    expect(second.deliveries?.map(({ status }) => status)).toEqual([DeliveryStatus.notSent]);
    expect(readState(directory).checks[0]?.openIncidents).toEqual(['oncall']);
  });

  it('resolves once on recovery, under the dedup key of the trigger', async () => {
    const fixture = await startFixture(
      [{ status: 500 }, { status: 200 }, { status: 200 }],
      [{ status: 202 }, { status: 202 }],
    );
    const directory = writeMonitorDirectory({
      'config.yml': configText,
      'a.monitor.yml': serviceCheck('a', fixture.origin),
    });
    await runOnce(directory, fixture, environment);
    await runOnce(directory, fixture, environment);
    await runOnce(directory, fixture, environment);

    const bodies = postedBodies(fixture);
    expect(bodies.map((body) => body.event_action)).toEqual(['trigger', 'resolve']);
    expect(new Set(bodies.map((body) => body.dedup_key))).toEqual(new Set(['stx/a']));
    expect(bodies[1]).not.toHaveProperty('payload');
    expect(readState(directory).checks[0]).not.toHaveProperty('openIncidents');
  });

  it('retries a trigger that was not delivered on the next failing run', async () => {
    const fixture = await startFixture(
      [{ status: 500 }, { status: 500 }],
      [{ status: 500 }, { status: 500 }, { status: 500 }, { status: 202 }],
    );
    const directory = writeMonitorDirectory({
      'config.yml': configText,
      'a.monitor.yml': serviceCheck('a', fixture.origin),
    });
    const first = await runOnce(directory, fixture, environment);
    expect(first.deliveries?.[0]).toMatchObject({
      status: DeliveryStatus.failed,
      attempts: 3,
      httpStatus: 500,
    });
    expect(JSON.stringify(first)).not.toContain(routingKey);
    expect(readState(directory).checks[0]).not.toHaveProperty('openIncidents');

    const second = await runOnce(directory, fixture, environment);
    expect(second.deliveries?.[0]).toMatchObject({ status: DeliveryStatus.sent, attempts: 1 });
    expect(readState(directory).checks[0]?.openIncidents).toEqual(['oncall']);
  });

  it('does not retry a 400, and a refused resolve closes the incident', async () => {
    const fixture = await startFixture(
      [{ status: 500 }, { status: 200 }, { status: 200 }],
      [{ status: 202 }, { status: 400 }],
    );
    const directory = writeMonitorDirectory({
      'config.yml': configText,
      'a.monitor.yml': serviceCheck('a', fixture.origin),
    });
    await runOnce(directory, fixture, environment);
    const refused = await runOnce(directory, fixture, environment);
    expect(refused.deliveries?.[0]).toMatchObject({
      status: DeliveryStatus.failed,
      attempts: 1,
      httpStatus: 400,
    });
    expect(readState(directory).checks[0]).not.toHaveProperty('openIncidents');
    await runOnce(directory, fixture, environment);
    expect(postedBodies(fixture)).toHaveLength(2);
  });

  it('cuts the dedup key to 255 and the summary to 1,024 characters', async () => {
    const fixture = await startFixture([{ status: 500 }], [{ status: 202 }]);
    const longName = `n${'x'.repeat(1100)}`;
    const directory = writeMonitorDirectory({
      'config.yml': configText.replace('dedupKeyPrefix: stx', `dedupKeyPrefix: ${'p'.repeat(300)}`),
      'a.monitor.yml': serviceCheck(longName, fixture.origin),
    });
    await runOnce(directory, fixture, environment);

    const [body] = postedBodies(fixture);
    expect(body?.dedup_key).toHaveLength(255);
    expect(body?.payload?.summary).toHaveLength(1024);
  });

  it('fails the delivery naming the variable when the routing key is unset', async () => {
    const fixture = await startFixture([{ status: 500 }], [{ status: 202 }]);
    const directory = writeMonitorDirectory({
      'config.yml': configText,
      'a.monitor.yml': serviceCheck('a', fixture.origin),
    });
    const report = await runOnce(directory, fixture, {});

    expect(report.deliveries?.[0]).toMatchObject({
      status: DeliveryStatus.failed,
      attempts: 0,
      reason: 'routing key names PD_KEY, which is not set',
    });
    expect(postedBodies(fixture)).toHaveLength(0);
  });

  it('posts and reports no secret but the routing key to PagerDuty', async () => {
    const fixture = await startFixture(
      [{ status: 500 }],
      [{ status: 500 }, { status: 500 }, { status: 500 }],
    );
    const directory = writeMonitorDirectory({
      'config.yml': configText,
      'a.monitor.yml': serviceCheck('a', fixture.origin).replace(
        '/svc',
        '/svc?token={{env.OTHER_SECRET}}',
      ),
    });
    const report = await runOnce(directory, fixture, { ...environment, OTHER_SECRET: otherSecret });

    const posted = fixture.listRecordedRequests().map(({ body }) => body);
    expect(posted.length).toBeGreaterThan(0);
    expect(sentinels.scanTexts([...posted, JSON.stringify(report)])).toEqual([]);
    expect(await sentinels.scanFiles([`${directory}/state.json`])).toEqual([]);
    expect(JSON.stringify(report)).not.toContain(routingKey);
  });

  it('is the channel createAlertChannel builds for a pagerduty config', () => {
    const sender = new LoopbackOnlyHttpRequester(new NodeHttpRequester(new FakeClock()));
    const channel = createAlertChannel(
      'oncall',
      { pagerduty: { routingKey: '{{env.PD_KEY}}' } },
      {
        slackNotifier: new WebhookSlackNotifier(sender),
        httpRequester: sender,
        clock: new FakeClock(),
      },
    );
    expect(channel).toBeInstanceOf(PagerDutyAlertChannel);
    expect(channel?.destination).toBe('{{env.PD_KEY}}');
  });

  it('keeps open incidents when config.yml has an Error', async () => {
    const fixture = await startFixture(
      [{ status: 500 }, { status: 500 }, { status: 200 }],
      [{ status: 202 }, { status: 202 }],
    );
    const directory = writeMonitorDirectory({
      'config.yml': configText,
      'a.monitor.yml': serviceCheck('a', fixture.origin),
    });
    await runOnce(directory, fixture, environment);
    writeFileSync(`${directory}/config.yml`, 'channels:\n  oncall: { bogus: 1 }\n');
    await runOnce(directory, fixture, environment);
    expect(readState(directory).checks[0]?.openIncidents).toEqual(['oncall']);
    writeFileSync(`${directory}/config.yml`, configText);
    await runOnce(directory, fixture, environment);

    expect(postedBodies(fixture).map((body) => body.event_action)).toEqual(['trigger', 'resolve']);
    expect(readState(directory).checks[0]).not.toHaveProperty('openIncidents');
  });

  it('spends one retry budget on a PagerDuty outage and does not delay the next channel', async () => {
    const names = ['a', 'b', 'c', 'd', 'e'];
    const fixture = await startFixture(
      names.map(() => ({ status: 500 })),
      Array(7).fill({ status: 500 }),
    );
    const directory = writeMonitorDirectory({
      'config.yml': `${configText}  team: { slack: { webhook: "{{env.HOOK_TEAM}}" }, default: true }\n`,
      ...Object.fromEntries(
        names.map((name) => [`${name}.monitor.yml`, serviceCheck(name, fixture.origin)]),
      ),
    });
    const timer = new FakeTimer(new FakeClock());
    const report = await runOnce(
      directory,
      fixture,
      { ...environment, HOOK_TEAM: `${fixture.origin}/hooks/team` },
      timer,
    );

    expect(timer.waits).toEqual([30_000, 30_000]);
    const pagerDuty = report.deliveries?.filter(({ kind }) => kind === AlertChannelKind.pagerduty);
    expect(pagerDuty?.map(({ attempts }) => attempts)).toEqual([3, 1, 1, 1, 1]);
    expect(pagerDuty?.every(({ status }) => status === DeliveryStatus.failed)).toBe(true);
    const slack = report.deliveries?.filter(({ kind }) => kind === AlertChannelKind.slack);
    expect(slack?.map(({ status }) => status)).toEqual([DeliveryStatus.sent]);
    expect(readState(directory).checks.every((check) => check.openIncidents === undefined)).toBe(
      true,
    );
  });
});
