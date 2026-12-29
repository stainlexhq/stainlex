import { readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { SpecPointerService } from '@stainlex/openapi';
import { afterEach, describe, expect, it } from 'vitest';

import { createAlertChannel } from '../alert-channel.wiring.js';
import { defaultMonitorConcurrency } from '../constants/monitor-defaults.constant.js';
import type { IDeliveryResult } from '../interfaces/i-delivery-result.js';
import type { IMailMessage } from '../interfaces/i-mail-message.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { IMailTransport } from '../ports/mail-transport.port.js';
import { FakeClock, FakeTimer, HoldingTimer } from '../test-support/fake-time.spec-support.js';
import {
  createScriptedServer,
  LoopbackOnlyHttpRequester,
  RefusingScriptSandbox,
  ScriptedAction,
  type IScriptedRoute,
  type IScriptedServerHandle,
} from '../test-support/monitor.spec-support.js';
import { AjvCompilingValidatorSource } from './ajv-compiling.validator-source.js';
import { buildCheckFileLoader, writeMonitorDirectory } from './check-file-loader.spec-support.js';
import { CheckRunService } from './check-run.service.js';
import { FileRunHistoryStore } from './file.run-history-store.js';
import { FileRunReportStore } from './file.run-report-store.js';
import { JsonFileMonitorStateStore } from './json-file.monitor-state-store.js';
import { MonitorRunService } from './monitor-run.service.js';
import { NodeHttpRequester } from './node.http-requester.js';
import { NotificationService } from './notification.service.js';
import { PagerDutyAlertChannel } from './pagerduty.alert-channel.js';
import { StepExecutorService } from './step-executor.service.js';
import { WebhookSlackNotifier } from './webhook.slack-notifier.js';

const scriptedServer = createScriptedServer();
const cleanups: Array<() => Promise<void> | void> = [];

/** The host every spec address names, answered by the scripted server, so no payload holds its port. */
const host = 'svc.monitor.invalid';

/** The headers of a payload that a receiver reads; the rest belong to the HTTP client. */
const payloadHeaders = ['content-type', 'webhook-id', 'webhook-timestamp', 'webhook-signature'];

/** Where the payloads recorded before task 1702 are. */
const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/monitor/alert-payloads', import.meta.url),
);

const channelsText = `channels:
  team: { slack: { webhook: "{{env.HOOK_TEAM}}" }, default: true }
  mail: { email: { smtp: "{{env.SMTP_URL}}", from: "monitor@example.com", to: ["team@example.com"] }, default: true }
  oncall: { pagerduty: { routingKey: "{{env.PD_KEY}}", dedupKeyPrefix: stx }, default: true }
  audit: { webhook: { url: "{{env.AUDIT_URL}}", secret: "{{env.AUDIT_SECRET}}" }, default: true }
`;

const environment: Readonly<Record<string, string>> = {
  HOOK_TEAM: `http://${host}/hooks/team`,
  SMTP_URL: 'smtp://relay.example.com:587',
  PD_KEY: 'spec-routing-key',
  AUDIT_URL: `http://${host}/audit`,
  AUDIT_SECRET: `whsec_${Buffer.from('spec-signing-key').toString('base64')}`,
};

/** One POST a channel made, as its receiver got it. */
interface IRecordedPost {
  path: string;
  headers: Readonly<Record<string, string>>;
  body: string;
}

/** Everything one run sent, how each delivery ended and the state it left. */
interface IRecordedRun {
  at: string;
  location: string;
  posts: IRecordedPost[];
  mails: IMailMessage[];
  deliveries: readonly IDeliveryResult[];
  state: IMonitorState;
}

/** Where and when one run happens. */
interface IRunPlace {
  directory: string;
  location: string;
  /** Minutes after 10:00 UTC. */
  minute: number;
  /** The history directory the locations share; `null` for none. */
  history: string | null;
}

/** A mail transport that keeps each message and accepts all but the second, which it asks to have again. */
class RecordingMailTransport implements IMailTransport {
  readonly sent: IMailMessage[] = [];

  send(message: IMailMessage): ReturnType<IMailTransport['send']> {
    this.sent.push(message);
    const isDelivered = this.sent.length !== 2;
    return Promise.resolve({
      isDelivered,
      replyCode: isDelivered ? null : 451,
      isPermanent: false,
      reason: isDelivered ? null : 'try again later',
    });
  }
}

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    await cleanup();
  }
});

/** One scripted server: each path of the monitored API and each receiver, answering its statuses in turn. */
async function startServer(
  api: Readonly<Record<string, readonly number[]>>,
  receivers: Readonly<Record<string, readonly number[]>>,
): Promise<IScriptedServerHandle> {
  const toRoute = (
    method: 'GET' | 'POST',
    path: string,
    statuses: readonly number[],
  ): IScriptedRoute => ({
    method,
    path,
    responses: statuses.map((status) => ({
      action: ScriptedAction.respond,
      status,
      rawBody: '{}',
    })),
  });
  const accepted = Array<number>(60).fill(202);
  const handle = await scriptedServer.start([
    ...Object.entries(api).map(([path, statuses]) => toRoute('GET', path, statuses)),
    ...['/hooks/team', '/v2/enqueue', '/audit'].map((path) =>
      toRoute('POST', path, [...(receivers[path] ?? []), ...accepted]),
    ),
  ]);
  cleanups.push(() => handle.stop());
  return handle;
}

/** A check of one path that asserts a 200; `extra` is YAML before its steps. */
function writeCheck(name: string, url: string, extra = ''): Record<string, string> {
  return {
    [`${name}.monitor.yml`]: `name: ${name}\n${extra}steps:\n  - request:\n      method: GET\n      url: ${url}\n    assert:\n      - source: status\n        is: equals\n        value: 200\n`,
  };
}

/** A directory of files, deleted after the test. */
function writeTemporaryDirectory(files: Readonly<Record<string, string>>): string {
  const directory = writeMonitorDirectory(files);
  cleanups.push(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

/** Runs the monitor once at a place, and records what each channel sent. */
async function recordRun(
  place: IRunPlace,
  server: IScriptedServerHandle,
  mailbox: RecordingMailTransport,
): Promise<IRecordedRun> {
  const clock = new FakeClock(new Date(Date.UTC(2026, 11, 29, 10, place.minute)));
  const timer = new FakeTimer(clock);
  const sender = new LoopbackOnlyHttpRequester(
    new NodeHttpRequester(clock),
    new Map([[host, Number(new URL(server.origin).port)]]),
  );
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
          : new PagerDutyAlertChannel(name, config.pagerduty, sender, `http://${host}/v2/enqueue`),
      timer,
    ),
    {
      clock,
      httpRequester: sender,
      timer: new HoldingTimer(),
      random: { nextFloat: (): number => 0.5 },
      stateStore: new JsonFileMonitorStateStore(new AjvCompilingValidatorSource()),
      createRunHistoryStore: (history): FileRunHistoryStore => new FileRunHistoryStore(history),
      reportStore: new FileRunReportStore(),
      loadApiModel: { load: (): Promise<null> => Promise.resolve(null) },
      validatorSource: new AjvCompilingValidatorSource(),
    },
  );
  const postsBefore = server.listRecordedRequests().length;
  const mailsBefore = mailbox.sent.length;
  const report = await service.run(
    {
      checkDirectory: place.directory,
      statePath: `${place.directory}/state.json`,
      names: [],
      isDueOnly: false,
      environmentName: null,
      label: 'nightly',
      runnerIntervalMs: null,
      runnerLabel: 'spec runner',
      isNotifying: true,
      concurrency: defaultMonitorConcurrency,
      repositoryRoot: place.directory,
      reportPath: null,
      overlapSkippedByName: new Map(),
      hostTimeLimitMs: null,
      location: place.location,
      history: place.history,
      dashboard: null,
      includesDashboardExcerpts: true,
      environment,
      buildSource: {
        startDirectory: place.directory,
        configOverride: null,
        specOverrides: [],
        isVerbose: false,
        allowRemoteRefs: false,
      },
    },
    new AbortController().signal,
  );
  const posts = server
    .listRecordedRequests()
    .slice(postsBefore)
    .filter(({ method }) => method === 'POST')
    .map(({ path, headers, body }) => ({
      path,
      headers: Object.fromEntries(
        payloadHeaders.flatMap((name) => {
          const value = headers[name];
          return value === undefined ? [] : [[name, value]];
        }),
      ),
      body,
    }));
  return {
    at: report.startedAt,
    location: place.location,
    posts,
    mails: mailbox.sent.slice(mailsBefore),
    deliveries: report.deliveries ?? [],
    state: JSON.parse(readFileSync(`${place.directory}/state.json`, 'utf8')) as IMonitorState,
  };
}

/** Eight runs of one location: first and repeated failures, recoveries, missed runs, a skipped check, every-run. */
async function recordOneLocation(): Promise<IRecordedRun[]> {
  const server = await startServer(
    {
      '/flapping': [500, 500, 200, 200, 500, 500, 200, 500],
      '/steady': [200, 200, 200, 200, 200, 200, 200, 200],
      '/late': [200, 500, 500, 500, 500, 200, 500, 500],
      '/chatty': [200, 200, 500, 500, 200, 200, 200, 500],
    },
    {
      // Triggers that fail and are tried again on the next run, one refused, then a resolve that fails its retries,
      // so `late` fails again while its incident is still open.
      '/v2/enqueue': [
        500, 500, 500, 500, 202, 202, 202, 500, 500, 500, 202, 400, 202, 500, 500, 500,
      ],
      '/audit': [500, 202, 202, 429, 500, 503, 400],
      '/hooks/team': [429, 202, 500],
    },
  );
  const every = 'schedule: { every: 5m }\n';
  const directory = writeTemporaryDirectory({
    'config.yml': channelsText,
    ...writeCheck('flapping', `http://${host}/flapping`, every),
    ...writeCheck('steady', `http://${host}/steady`, every),
    ...writeCheck('late', `http://${host}/late`),
    ...writeCheck('chatty', `http://${host}/chatty`, `${every}notify: every-run\n`),
    ...writeCheck('unset', '"{{env.NOT_SET}}/health"', every),
  });
  const mailbox = new RecordingMailTransport();
  const runs: IRecordedRun[] = [];
  // The gaps of 26 and 31 minutes miss runs: once as `flapping` fails again, once as it recovers.
  for (const minute of [0, 5, 10, 15, 41, 46, 77, 82]) {
    runs.push(
      await recordRun({ directory, location: 'default', minute, history: null }, server, mailbox),
    );
  }
  return runs;
}

/** Runs of two locations that must agree: one failing alone, a change opened, repeated, resolved and opened again. */
async function recordQuorum(): Promise<IRecordedRun[]> {
  const server = await startServer(
    {
      '/a': [500, 500, 500, 500, 200, 200, 500],
      '/b': [500, 500, 500, 200, 200, 500],
      '/chatty-a': [500, 500, 500, 500, 200, 200, 500],
      '/chatty-b': [500, 500, 500, 200, 200, 500],
    },
    { '/v2/enqueue': [500, 500, 500, 500], '/audit': [500, 202, 503] },
  );
  const writeLocation = (location: string): string =>
    writeTemporaryDirectory({
      'config.yml': `${channelsText}quorum: { minFailingLocations: 2 }\n`,
      ...writeCheck('orders', `http://${host}/${location}`, 'schedule: { every: 5m }\n'),
      ...writeCheck(
        'chatty',
        `http://${host}/chatty-${location}`,
        'schedule: { every: 5m }\nnotify: every-run\n',
      ),
    });
  const directories: Readonly<Record<string, string>> = {
    a: writeLocation('a'),
    b: writeLocation('b'),
  };
  const history = writeTemporaryDirectory({});
  const mailbox = new RecordingMailTransport();
  const runs: IRecordedRun[] = [];
  // At 0 and 20 each fails alone, its peer stale; at 21 location a opens a change it has seen failing before.
  const visits: ReadonlyArray<readonly [string, number]> = [
    ['a', 0],
    ['b', 20],
    ['a', 21],
    ['b', 22],
    ['a', 26],
    ['b', 27],
    ['a', 31],
    ['b', 32],
    ['a', 36],
    ['b', 37],
    ['a', 41],
    ['b', 42],
    ['a', 46],
  ];
  for (const [location, minute] of visits) {
    const directory = directories[location] ?? '';
    runs.push(await recordRun({ directory, location, minute, history }, server, mailbox));
  }
  return runs;
}

describe('What every alert channel sends (F50, task 1702)', () => {
  it('sends what every channel sent before', async () => {
    const recorded = { 'one-location': recordOneLocation, quorum: recordQuorum };
    for (const [name, record] of Object.entries(recorded)) {
      const text = `${JSON.stringify(await record(), null, 2)}\n`;
      await expect(text, name).toMatchFileSnapshot(`${fixtureDirectory}/${name}.json`);
    }
  });
});
