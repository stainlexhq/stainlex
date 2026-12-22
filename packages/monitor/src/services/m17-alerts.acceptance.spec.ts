import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';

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
import { AlertChannelKind } from '../enums/alert-channel-kind.enum.js';
import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import type { IApiModelLoader } from '../interfaces/i-api-model-loader.js';
import type { IMailMessage } from '../interfaces/i-mail-message.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { IMonitorRunRequest } from '../interfaces/i-monitor-run-request.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { IPagerDutyEvent } from '../interfaces/i-pagerduty-event.js';
import type { IMailTransport } from '../ports/mail-transport.port.js';
import type { IRunHistoryStore } from '../ports/run-history-store.port.js';
import { FakeClock, FakeTimer } from '../test-support/fake-time.spec-support.js';
import { LoopbackOnlyHttpRequester } from '../test-support/loopback-only.spec-support.js';
import { RefusingScriptSandbox } from '../test-support/refusing-script-sandbox.spec-support.js';
import { AjvCompilingValidatorSource } from './ajv-compiling.validator-source.js';
import { buildCheckFileLoader, writeMonitorDirectory } from './check-file-loader.spec-support.js';
import { CheckRunService } from './check-run.service.js';
import { FileRunHistoryStore } from './file.run-history-store.js';
import { FileRunReportStore } from './file.run-report-store.js';
import { GlobalRandom } from './global.random.js';
import { JsonFileMonitorStateStore } from './json-file.monitor-state-store.js';
import { MonitorRunService } from './monitor-run.service.js';
import { summariseRunOnce } from './run-once-summary.function.js';
import { NodeHttpRequester } from './node.http-requester.js';
import { NotificationService } from './notification.service.js';
import { PagerDutyAlertChannel } from './pagerduty.alert-channel.js';
import { StepExecutorService } from './step-executor.service.js';
import { WebhookSlackNotifier } from './webhook.slack-notifier.js';

const { scriptedServer } = createConformanceModule(
  createSourcePositionsModule().yamlSourceService,
  { run: () => Promise.reject(new Error('this spec runs no driver')) },
);
const stops: Array<() => Promise<void>> = [];
const signingKey = 'acceptance-signing-key';
const signingSecret = `whsec_${Buffer.from(signingKey).toString('base64')}`;
const routingKey = 'pd-routing-key-0123456789abcdef';

/** The four channels of `config.yml`, each reading its secret from the environment. */
const channelsText = `channels:
  team: { slack: { webhook: "{{env.HOOK_TEAM}}" }, default: true }
  mail: { email: { smtp: "{{env.SMTP_URL}}", from: "monitor@example.test", to: ["team@example.test"] }, default: true }
  oncall: { pagerduty: { routingKey: "{{env.PD_KEY}}", dedupKeyPrefix: stx }, default: true }
  audit: { webhook: { url: "{{env.AUDIT_URL}}", secret: "{{env.AUDIT_SECRET}}" }, default: true }
`;

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

/** One answer of a scripted route. */
interface IAnswer {
  status: number;
}

/** A mail transport that keeps each message it was given and accepts it. */
class RecordingMailTransport implements IMailTransport {
  readonly sent: IMailMessage[] = [];

  send(message: IMailMessage): ReturnType<IMailTransport['send']> {
    this.sent.push(message);
    return Promise.resolve({
      isDelivered: true,
      replyCode: null,
      isPermanent: false,
      reason: null,
    });
  }
}

/** One scripted server: the monitored API, Slack, PagerDuty and the signed-webhook receiver. */
async function startFixture(
  api: readonly IAnswer[],
  pagerDuty: readonly IAnswer[],
): Promise<IScriptedServerHandle> {
  const respond = (answers: readonly IAnswer[]): IScriptedRoute['responses'] =>
    answers.map(({ status }) => ({ action: ScriptedAction.respond, status, rawBody: '{}' }));
  const accepted = Array<IAnswer>(10).fill({ status: 200 });
  const handle = await scriptedServer.start([
    { method: 'GET', path: '/svc', responses: respond(api) },
    { method: 'POST', path: '/v2/enqueue', responses: respond(pagerDuty) },
    { method: 'POST', path: '/hooks/team', responses: respond(accepted) },
    { method: 'POST', path: '/audit', responses: respond(accepted) },
  ]);
  stops.push(() => handle.stop());
  return handle;
}

/** One run of the monitor over the directory, every channel delivering to the fixture or the recording mailbox. */
async function runOnce(
  directory: string,
  fixture: IScriptedServerHandle,
  mailbox: RecordingMailTransport,
  unsetNames: readonly string[] = [],
): Promise<IMonitorRunReport> {
  const clock = new FakeClock(new Date('2026-12-21T10:00:00.000Z'));
  const timer = new FakeTimer(clock);
  const sender = new LoopbackOnlyHttpRequester(new NodeHttpRequester(clock));
  const loader: IApiModelLoader = { load: () => Promise.resolve(null) };
  const parts = {
    slackNotifier: new WebhookSlackNotifier(sender),
    httpRequester: sender,
    clock,
    createMailTransport: (): IMailTransport => mailbox,
  };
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
          ? createAlertChannel(name, config, parts)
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
    environment: Object.fromEntries(
      Object.entries({
        HOOK_TEAM: `${fixture.origin}/hooks/team`,
        SMTP_URL: 'smtp://relay.example.test:587',
        PD_KEY: routingKey,
        AUDIT_URL: `${fixture.origin}/audit`,
        AUDIT_SECRET: signingSecret,
      }).filter(([name]) => !unsetNames.includes(name)),
    ),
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

/** A directory holding the four channels and one check of the fixture's `/svc`. */
function writeDirectory(fixture: IScriptedServerHandle): string {
  return writeMonitorDirectory({
    'config.yml': channelsText,
    'a.monitor.yml': `name: a\nsteps:\n  - request:\n      method: GET\n      url: ${fixture.origin}/svc\n    assert:\n      - source: status\n        is: equals\n        value: 200\n`,
  });
}

/** The state file the last run wrote. */
function readState(directory: string): IMonitorState {
  return JSON.parse(readFileSync(`${directory}/state.json`, 'utf8')) as IMonitorState;
}

/** Each delivery as `[kind, event, status]`. */
function summariseDeliveries(report: IMonitorRunReport): string[][] {
  return (report.deliveries ?? []).map(({ kind, event, status }) => [kind, event, status]);
}

describe('M17 alert channels end to end (F48, task 1223)', () => {
  it('m17-alerts-acceptance-1: a failing then recovering check reaches Slack, email, PagerDuty and a signed webhook', async () => {
    const fixture = await startFixture(
      [{ status: 500 }, { status: 200 }],
      Array(2).fill({ status: 202 }),
    );
    const directory = writeDirectory(fixture);
    const mailbox = new RecordingMailTransport();

    const failing = await runOnce(directory, fixture, mailbox);
    const recovered = await runOnce(directory, fixture, mailbox);

    expect(summariseDeliveries(failing)).toEqual([
      [AlertChannelKind.webhook, 'failed', DeliveryStatus.sent],
      [AlertChannelKind.email, 'run', DeliveryStatus.sent],
      [AlertChannelKind.pagerduty, 'trigger', DeliveryStatus.sent],
      [AlertChannelKind.slack, 'run', DeliveryStatus.sent],
    ]);
    expect(summariseDeliveries(recovered)).toEqual([
      [AlertChannelKind.webhook, 'recovered', DeliveryStatus.sent],
      [AlertChannelKind.email, 'run', DeliveryStatus.sent],
      [AlertChannelKind.pagerduty, 'resolve', DeliveryStatus.sent],
      [AlertChannelKind.slack, 'run', DeliveryStatus.sent],
    ]);
    expect(mailbox.sent).toHaveLength(2);
    const pagerDuty = fixture
      .listRecordedRequests()
      .filter(({ path }) => path === '/v2/enqueue')
      .map(({ body }) => JSON.parse(body) as IPagerDutyEvent);
    expect(pagerDuty.map(({ event_action: action }) => action)).toEqual(['trigger', 'resolve']);
    expect(new Set(pagerDuty.map(({ dedup_key: key }) => key))).toEqual(new Set(['stx/a']));
    const audit = fixture.listRecordedRequests().filter(({ path }) => path === '/audit');
    expect(audit).toHaveLength(2);
    for (const { headers, body } of audit) {
      const expected = createHmac('sha256', Buffer.from(signingKey))
        .update(`${headers['webhook-id']}.${headers['webhook-timestamp']}.${body}`)
        .digest('base64');
      expect(headers['webhook-signature']).toBe(`v1,${expected}`);
    }
    expect(failing.isFailing).toBe(true);
    expect(recovered.isFailing).toBe(false);
  });

  it('m17-alerts-acceptance-2: a PagerDuty 500 fails the run, then 202 on the next run delivers and opens the incident', async () => {
    const fixture = await startFixture(
      [{ status: 500 }, { status: 500 }],
      [{ status: 500 }, { status: 500 }, { status: 500 }, { status: 202 }],
    );
    const directory = writeDirectory(fixture);
    const mailbox = new RecordingMailTransport();

    const first = await runOnce(directory, fixture, mailbox);
    expect(summariseRunOnce(first).deliveriesFailed).toBe(1);
    expect(first.deliveries?.find(({ kind }) => kind === AlertChannelKind.pagerduty)).toMatchObject(
      {
        status: DeliveryStatus.failed,
        attempts: 3,
        httpStatus: 500,
      },
    );
    expect(readState(directory).checks[0]).not.toHaveProperty('openIncidents');
    const deliveryErrors = first.diagnostics.filter(({ code }) => code.startsWith('Monitor/Alert'));
    expect(deliveryErrors.map(({ code }) => code)).toEqual(['Monitor/AlertDeliveryFailed']);
    expect(deliveryErrors[0]?.message).toContain('oncall');
    expect(JSON.stringify(first)).not.toContain(routingKey);

    const second = await runOnce(directory, fixture, mailbox);
    expect(summariseRunOnce(second).deliveriesFailed).toBe(0);
    expect(second.diagnostics.some(({ code }) => code.startsWith('Monitor/Alert'))).toBe(false);
    expect(
      second.deliveries?.find(({ kind }) => kind === AlertChannelKind.pagerduty),
    ).toMatchObject({
      status: DeliveryStatus.sent,
      attempts: 1,
    });
    expect(readState(directory).checks[0]?.openIncidents).toEqual(['oncall']);
  });

  it('m17-alerts-acceptance-3: a channel whose secret is unset raises one AlertSecretMissing naming the variable, never a value', async () => {
    const fixture = await startFixture([{ status: 500 }], Array(1).fill({ status: 202 }));
    const directory = writeDirectory(fixture);

    const report = await runOnce(directory, fixture, new RecordingMailTransport(), ['PD_KEY']);

    const alertErrors = report.diagnostics.filter(({ code }) => code.startsWith('Monitor/Alert'));
    expect(alertErrors.map(({ code }) => code)).toEqual(['Monitor/AlertSecretMissing']);
    expect(alertErrors[0]?.message).toContain('PD_KEY');
    expect(alertErrors[0]?.message).toContain('oncall');
    expect(report.isFailing).toBe(true);
    expect(JSON.stringify(report)).not.toContain(routingKey);
    expect(
      report.deliveries?.find(({ kind }) => kind === AlertChannelKind.pagerduty)?.failureCause,
    ).toBe('secretMissing');
  });

  it('m17-alerts-acceptance-4: a run with nothing to report for any channel is not failing and raises no alert diagnostic', async () => {
    const fixture = await startFixture([{ status: 200 }], []);
    const directory = writeDirectory(fixture);

    const report = await runOnce(directory, fixture, new RecordingMailTransport());

    expect(report.isFailing).toBe(false);
    expect(report.diagnostics.some(({ code }) => code.startsWith('Monitor/Alert'))).toBe(false);
    expect((report.deliveries ?? []).every(({ status }) => status !== DeliveryStatus.failed)).toBe(
      true,
    );
  });
});
