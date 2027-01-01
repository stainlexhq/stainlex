import { afterEach, describe, expect, it } from 'vitest';

import { createAlertChannel } from '../alert-channel.wiring.js';
import { AlertChannelKind } from '../enums/alert-channel-kind.enum.js';
import { AlertEventKind } from '../enums/alert-event-kind.enum.js';
import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorNotificationStatus } from '../enums/monitor-notification-status.enum.js';
import type { IAlertEvent } from '../interfaces/i-alert-event.js';
import type { IDeliveryOutcome } from '../interfaces/i-delivery-outcome.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { IMonitorRunRequest } from '../interfaces/i-monitor-run-request.js';
import type { IRunCompletionScope } from '../interfaces/i-run-completion-scope.js';
import type { IRunDeliveries } from '../interfaces/i-run-deliveries.js';
import {
  createScriptedServer,
  FakeClock,
  FakeTimer,
  LoopbackOnlyHttpRequester,
  ScriptedAction,
  type IScriptedServerHandle,
} from '../test-support/monitor.spec-support.js';
import { buildCheckFileLoader, writeMonitorDirectory } from './check-file-loader.spec-support.js';
import { CheckTransitionService } from './check-transition.service.js';
import { NodeHttpRequester } from './node.http-requester.js';
import { NotificationService } from './notification.service.js';
import { SlackMessageService } from './slack-message.service.js';
import { SlackRunContextService } from './slack-run-context.service.js';
import { WebhookSlackNotifier } from './webhook.slack-notifier.js';

const scriptedServer = createScriptedServer();
const signal = new AbortController().signal;
const stops: Array<() => Promise<void>> = [];
const loader = buildCheckFileLoader();

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

/** Starts a fake Slack that answers each path's responses in order. */
async function startSlack(
  routes: Record<string, Array<{ status: number; headers?: Record<string, string> }>>,
): Promise<IScriptedServerHandle> {
  const handle = await scriptedServer.start(
    Object.entries(routes).map(([path, responses]) => ({
      method: 'POST',
      path,
      responses: responses.map((response) => ({
        action: ScriptedAction.respond,
        status: response.status,
        headers: response.headers,
        rawBody: 'ok',
      })),
    })),
  );
  stops.push(() => handle.stop());
  return handle;
}

/** The service over a real requester restricted to loopback, Slack channels only, and a timer on a fake clock. */
function buildService(): { service: NotificationService; timer: FakeTimer } {
  const clock = new FakeClock();
  const timer = new FakeTimer(clock);
  const httpRequester = new LoopbackOnlyHttpRequester(new NodeHttpRequester(clock));
  const slackNotifier = new WebhookSlackNotifier(httpRequester);
  return {
    service: new NotificationService(
      (name, config) => createAlertChannel(name, config, { slackNotifier, httpRequester, clock }),
      timer,
    ),
    timer,
  };
}

/** A check named `name` with one step, and `extra` YAML before its steps (its `slack:` or `alerts:`). */
function checkText(name: string, extra: string): string {
  return `name: ${name}\n${extra}steps:\n  - request: { method: GET, url: "http://127.0.0.1:9/" }\n`;
}

/** A check that posts to the webhook held by `{{env.<hook>}}`. */
function slackCheck(name: string, hook: string): string {
  return checkText(name, `slack: { webhook: "{{env.${hook}}}" }\n`);
}

/** The draft report of the run: every check failed, so each route has a message. */
function draftOf(names: readonly string[]): IMonitorRunReport {
  return {
    schemaVersion: 1,
    label: 'nightly',
    startedAt: '2026-12-18T10:00:00.000Z',
    finishedAt: '2026-12-18T10:00:01.000Z',
    isFailing: true,
    checks: names.map((name) => ({
      name,
      file: `${name}.monitor.yml`,
      status: MonitorCheckStatus.failed,
      attempts: 1,
      maxAttempts: 1,
      durationMs: 5,
      steps: [],
      recovered: false,
      missedRuns: 0,
      overlapSkipped: 0,
    })),
    notifications: [],
    diagnostics: [],
  };
}

/** The run's completion scope over a directory of the files given. */
function scopeOf(
  files: Readonly<Record<string, string>>,
  environment: Readonly<Record<string, string>>,
  isNotifying = true,
): IRunCompletionScope {
  const directory = writeMonitorDirectory(files);
  const load = loader.load(directory);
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
    isNotifying,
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
  };
  return {
    request,
    selected: load.checks,
    loadedCheckNames: load.checks.map(({ file }) => file.name),
    schedulesByCheck: new Map(),
    previous: { schemaVersion: 1, checks: [] },
    previousRevision: null,
    isStateUnreadable: false,
    isSettingsInvalid: false,
    settings: load.settings,
    links: new SlackRunContextService().resolveLinks(request, load.checks, { secrets: [] }),
  };
}

/** Delivers the run over the files given, every check failed. */
function deliverRun(
  service: NotificationService,
  files: Readonly<Record<string, string>>,
  environment: Readonly<Record<string, string>>,
  isNotifying = true,
): Promise<IRunDeliveries> {
  const scope = scopeOf(files, environment, isNotifying);
  const draft = draftOf(scope.selected.map(({ file }) => file.name));
  const transitions = new CheckTransitionService().computeTransitions({
    previous: scope.previous,
    results: draft.checks,
    now: new Date(draft.startedAt),
    runnerIntervalMs: null,
    intervals: [],
  });
  return service.deliver(draft, transitions, scope, signal);
}

describe('NotificationService (F48, task 940)', () => {
  it('posts exactly one message per webhook per run', async () => {
    const slack = await startSlack({
      '/hooks/a': [{ status: 200 }],
      '/hooks/b': [{ status: 200 }],
    });
    const environment = {
      HOOK_A: `${slack.origin}/hooks/a`,
      HOOK_B: `${slack.origin}/hooks/b`,
    };
    const { service, timer } = buildService();
    const files = {
      'a.monitor.yml': slackCheck('a', 'HOOK_A'),
      'b.monitor.yml': slackCheck('b', 'HOOK_B'),
    };
    const scope = scopeOf(files, environment);
    const { notifications } = await service.deliver(draftOf(['a', 'b']), [], scope, signal);
    expect(notifications.map(({ status }) => status)).toEqual([
      MonitorNotificationStatus.sent,
      MonitorNotificationStatus.sent,
    ]);
    const posts = slack.listRecordedRequests();
    expect(posts.map(({ path }) => path)).toEqual(['/hooks/a', '/hooks/b']);
    const [rendered] = new SlackMessageService().render(
      draftOf(['a', 'b']),
      [],
      new SlackRunContextService().buildRoutes(scope.selected),
      scope.links,
    );
    expect(JSON.parse(posts[0]?.body ?? '')).toEqual(rendered?.body);
    expect(timer.waits).toEqual([]);
  });

  it('sends no identifying header to Slack', async () => {
    const slack = await startSlack({ '/hooks/a': [{ status: 200 }] });
    const { service } = buildService();
    await deliverRun(
      service,
      { 'a.monitor.yml': slackCheck('a', 'HOOK_A') },
      { HOOK_A: `${slack.origin}/hooks/a` },
    );
    const names = Object.keys(slack.listRecordedRequests()[0]?.headers ?? {});
    expect(names.filter((name) => name.startsWith('x-stainlex-monitor'))).toEqual([]);
    expect(slack.listRecordedRequests()[0]?.headers['user-agent'] ?? '').not.toContain(
      'stainlex-monitor',
    );
  });

  it("spaces two webhooks' posts independently", async () => {
    const slack = await startSlack({
      '/hooks/a': [{ status: 200 }, { status: 200 }],
      '/hooks/b': [{ status: 200 }],
    });
    const environment = {
      HOOK_A: `${slack.origin}/hooks/a`,
      HOOK_B: `${slack.origin}/hooks/b`,
    };
    const { service, timer } = buildService();
    await deliverRun(
      service,
      {
        'config.yml':
          'channels:\n  again: { slack: { webhook: "{{env.HOOK_A}}" }, default: true }\n',
        'a.monitor.yml': slackCheck('a', 'HOOK_A'),
        'b.monitor.yml': slackCheck('b', 'HOOK_B'),
      },
      environment,
    );
    expect(slack.listRecordedRequests().map(({ path }) => path)).toEqual([
      '/hooks/a',
      '/hooks/b',
      '/hooks/a',
    ]);
    expect(timer.waits).toEqual([1100]);
  });

  it('waits Retry-After then retries a 429 at most twice', async () => {
    const limited = { status: 429, headers: { 'retry-after': '3' } };
    const slack = await startSlack({ '/hooks/a': [limited, limited, limited, { status: 200 }] });
    const { service, timer } = buildService();
    const { notifications, deliveries } = await deliverRun(
      service,
      { 'a.monitor.yml': slackCheck('a', 'HOOK_A') },
      { HOOK_A: `${slack.origin}/hooks/a` },
    );
    expect(timer.waits).toEqual([3000, 3000]);
    expect(slack.listRecordedRequests()).toHaveLength(3);
    expect(notifications[0]?.status).toBe(MonitorNotificationStatus.failed);
    expect(notifications[0]?.reason).toBe('Slack answered HTTP 429');
    expect(deliveries[0]?.attempts).toBe(3);
    expect(deliveries[0]?.httpStatus).toBe(429);
  });

  it('waits 30 s when a 429 has no Retry-After', async () => {
    const slack = await startSlack({ '/hooks/a': [{ status: 429 }, { status: 200 }] });
    const { service, timer } = buildService();
    const { notifications } = await deliverRun(
      service,
      { 'a.monitor.yml': slackCheck('a', 'HOOK_A') },
      { HOOK_A: `${slack.origin}/hooks/a` },
    );
    expect(timer.waits).toEqual([30_000]);
    expect(notifications[0]?.status).toBe(MonitorNotificationStatus.sent);
  });

  it('caps Retry-After at 60 s', async () => {
    const slack = await startSlack({
      '/hooks/a': [{ status: 429, headers: { 'retry-after': '61' } }, { status: 200 }],
      '/hooks/b': [{ status: 429, headers: { 'retry-after': '60' } }, { status: 200 }],
    });
    const { service, timer } = buildService();
    const {
      notifications: [over, at],
    } = await deliverRun(
      service,
      { 'a.monitor.yml': slackCheck('a', 'HOOK_A'), 'b.monitor.yml': slackCheck('b', 'HOOK_B') },
      { HOOK_A: `${slack.origin}/hooks/a`, HOOK_B: `${slack.origin}/hooks/b` },
    );
    expect(over).toEqual({
      webhook: '{{env.HOOK_A}}',
      status: MonitorNotificationStatus.failed,
      reason: 'Slack asked to retry after 61 s, over the 60 s limit',
    });
    expect(at?.status).toBe(MonitorNotificationStatus.sent);
    expect(timer.waits).toEqual([60_000]);
    expect(slack.listRecordedRequests().map(({ path }) => path)).toEqual([
      '/hooks/a',
      '/hooks/b',
      '/hooks/b',
    ]);
  });

  it('reports a failed delivery and exits 1 without throwing', async () => {
    const slack = await startSlack({ '/hooks/a': [{ status: 500 }] });
    const { service } = buildService();
    const { notifications, deliveries } = await deliverRun(
      service,
      {
        'a.monitor.yml': slackCheck('a', 'HOOK_A'),
        'b.monitor.yml': slackCheck('b', 'HOOK_UNSET'),
      },
      { HOOK_A: `${slack.origin}/hooks/a` },
    );
    expect(notifications).toEqual([
      {
        webhook: '{{env.HOOK_A}}',
        status: MonitorNotificationStatus.failed,
        reason: 'Slack answered HTTP 500',
      },
      {
        webhook: '{{env.HOOK_UNSET}}',
        status: MonitorNotificationStatus.failed,
        reason: 'webhook names HOOK_UNSET, which is not set or empty',
      },
    ]);
    expect(deliveries.map(({ attempts }) => attempts)).toEqual([1, 0]);
  });

  it('never prints the webhook URL', async () => {
    const url = 'http://127.0.0.1:1/services/T000/B000/secretwebhooktoken';
    const { service } = buildService();
    const outcome = await deliverRun(
      service,
      { 'a.monitor.yml': slackCheck('a', 'HOOK_A') },
      { HOOK_A: url },
    );
    expect(outcome.notifications[0]?.status).toBe(MonitorNotificationStatus.failed);
    expect(JSON.stringify(outcome)).not.toContain('secretwebhooktoken');
    expect(JSON.stringify(outcome)).not.toContain(url);
  });
});

describe('NotificationService with a webhook channel (F48 M17, task 1222)', () => {
  it('keeps webhook-id across retries', async () => {
    const receiver = await startSlack({ '/hook': [{ status: 500 }, { status: 200 }] });
    const { service, timer } = buildService();
    const { deliveries } = await deliverRun(
      service,
      {
        'config.yml':
          'channels:\n  ops: { webhook: { url: "{{env.HOOK}}", secret: "{{env.SIGNING}}" }, default: true }\n',
        'a.monitor.yml': checkText('a', ''),
      },
      { HOOK: `${receiver.origin}/hook`, SIGNING: 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw' },
    );
    const posts = receiver.listRecordedRequests();
    expect(posts).toHaveLength(2);
    expect(posts[0]?.headers['webhook-id']).toBe(posts[1]?.headers['webhook-id']);
    expect(JSON.parse(posts[1]?.body ?? '')).toMatchObject({ id: posts[1]?.headers['webhook-id'] });
    expect(timer.waits).toEqual([30_000]);
    expect(
      deliveries.map(({ kind, event, status, attempts }) => [kind, event, status, attempts]),
    ).toEqual([[AlertChannelKind.webhook, AlertEventKind.failed, DeliveryStatus.sent, 2]]);
  });
});

describe('NotificationService as the alert fan-out (F48 M17, task 1204)', () => {
  const settings = `channels:
  team: { slack: { webhook: "{{env.HOOK_TEAM}}" }, default: true }
  oncall: { email: { smtp: "{{env.SMTP_URL}}", from: "a@example.test", to: ["b@example.test"] } }
`;

  it('records one delivery per channel', async () => {
    const slack = await startSlack({
      '/hooks/own': [{ status: 200 }],
      '/hooks/team': [{ status: 200 }],
    });
    const { service } = buildService();
    const { deliveries, notifications } = await deliverRun(
      service,
      {
        'config.yml': settings,
        'a.monitor.yml': slackCheck('a', 'HOOK_OWN'),
        'b.monitor.yml': checkText('b', 'alerts: [oncall]\n'),
      },
      { HOOK_OWN: `${slack.origin}/hooks/own`, HOOK_TEAM: `${slack.origin}/hooks/team` },
    );
    expect(deliveries).toEqual([
      {
        channel: '{{env.HOOK_OWN}}',
        kind: AlertChannelKind.slack,
        event: AlertEventKind.run,
        checks: ['a'],
        status: DeliveryStatus.sent,
        attempts: 1,
        httpStatus: 200,
        reason: null,
        claimedBy: null,
      },
      {
        channel: 'oncall',
        kind: AlertChannelKind.email,
        event: AlertEventKind.run,
        checks: [],
        status: DeliveryStatus.notSent,
        attempts: 0,
        httpStatus: null,
        reason: 'not sent: this runtime has no adapter for the channel kind',
        claimedBy: null,
      },
      {
        channel: 'team',
        kind: AlertChannelKind.slack,
        event: AlertEventKind.run,
        checks: ['a'],
        status: DeliveryStatus.sent,
        attempts: 1,
        httpStatus: 200,
        reason: null,
        claimedBy: null,
      },
    ]);
    expect(notifications.map(({ webhook }) => webhook)).toEqual([
      '{{env.HOOK_OWN}}',
      '{{env.HOOK_TEAM}}',
    ]);
  });

  it('routes alerts: [] to no channel of config.yml, not even a default one', async () => {
    const { service } = buildService();
    const { deliveries } = await deliverRun(
      service,
      { 'config.yml': settings, 'a.monitor.yml': checkText('a', 'alerts: []\n') },
      {},
    );
    expect(deliveries).toEqual([]);
  });

  it('records every channel as notSent under --no-notify, sending nothing', async () => {
    const slack = await startSlack({ '/hooks/team': [{ status: 200 }] });
    const { service } = buildService();
    const { deliveries, notifications } = await deliverRun(
      service,
      { 'config.yml': settings, 'a.monitor.yml': checkText('a', '') },
      { HOOK_TEAM: `${slack.origin}/hooks/team` },
      false,
    );
    expect(deliveries.map(({ channel, status, reason }) => [channel, status, reason])).toEqual([
      ['team', DeliveryStatus.notSent, 'not sent: --no-notify'],
    ]);
    expect(notifications).toEqual([
      {
        webhook: '{{env.HOOK_TEAM}}',
        status: MonitorNotificationStatus.notSent,
        reason: 'not sent: --no-notify',
      },
    ]);
    expect(slack.listRecordedRequests()).toEqual([]);
  });
});

describe('NotificationService when a channel throws (F48 M17, task 1223)', () => {
  const settings = `channels:
  broken: { slack: { webhook: "{{env.HOOK_BROKEN}}" } }
  team: { slack: { webhook: "{{env.HOOK_TEAM}}" } }
`;

  it('records a failed delivery and still sends the other channels', async () => {
    const slack = await startSlack({ '/hooks/team': [{ status: 200 }] });
    const clock = new FakeClock();
    const httpRequester = new LoopbackOnlyHttpRequester(new NodeHttpRequester(clock));
    const slackNotifier = new WebhookSlackNotifier(httpRequester);
    const service = new NotificationService((name, config) => {
      const channel = createAlertChannel(name, config, { slackNotifier, httpRequester, clock });
      if (channel === null || name !== 'broken') {
        return channel;
      }
      return {
        kind: channel.kind,
        destination: channel.destination,
        planEvents: (alertScope): IAlertEvent[] => channel.planEvents(alertScope),
        deliver: (): Promise<IDeliveryOutcome> =>
          Promise.reject(new Error('boom with https://secret.example.test/token')),
      };
    }, new FakeTimer(clock));
    const { deliveries } = await deliverRun(
      service,
      {
        'config.yml': settings,
        'a.monitor.yml': checkText('a', 'alerts: [broken, team]\n'),
      },
      { HOOK_BROKEN: `${slack.origin}/hooks/broken`, HOOK_TEAM: `${slack.origin}/hooks/team` },
    );
    expect(
      deliveries.map(({ channel, status, attempts, reason }) => [
        channel,
        status,
        attempts,
        reason,
      ]),
    ).toEqual([
      ['broken', DeliveryStatus.failed, 1, 'Slack delivery threw: Error'],
      ['team', DeliveryStatus.sent, 1, null],
    ]);
    expect(slack.listRecordedRequests().map(({ path }) => path)).toEqual(['/hooks/team']);
  });
});
