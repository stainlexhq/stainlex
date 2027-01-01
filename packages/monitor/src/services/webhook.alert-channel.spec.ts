import { createHmac } from 'node:crypto';

import { afterEach, describe, expect, it } from 'vitest';

import { AlertEventKind } from '../enums/alert-event-kind.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorNotifyMode } from '../enums/monitor-notify-mode.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import { WebhookEventType } from '../enums/webhook-event-type.enum.js';
import type { IAlertEvent } from '../interfaces/i-alert-event.js';
import type { IAlertScope } from '../interfaces/i-alert-scope.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { ICheckTransition } from '../interfaces/i-check-transition.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { IWebhookEventBody } from '../interfaces/i-webhook-event-body.js';
import {
  createScriptedServer,
  FakeClock,
  LoopbackOnlyHttpRequester,
  ScriptedAction,
  SecretSentinelScanner,
  type IScriptedServerHandle,
} from '../test-support/monitor.spec-support.js';
import { NodeHttpRequester } from './node.http-requester.js';
import { WebhookAlertChannel } from './webhook.alert-channel.js';

const scriptedServer = createScriptedServer();
const signal = new AbortController().signal;
const stops: Array<() => Promise<void>> = [];
const sentinels = new SecretSentinelScanner(2);
const keyText = `${sentinels.values[0] ?? ''}_key`;
const secret = `whsec_${btoa(keyText)}`;
const config = { url: '{{env.HOOK}}', secret: '{{env.SIGNING}}' };

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

/** Starts a receiver that answers each POST to `/hook` with the next status. */
async function startReceiver(statuses: readonly number[]): Promise<IScriptedServerHandle> {
  const handle = await scriptedServer.start([
    {
      method: 'POST',
      path: '/hook',
      responses: statuses.map((status) => ({
        action: ScriptedAction.respond,
        status,
        rawBody: 'ok',
      })),
    },
  ]);
  stops.push(() => handle.stop());
  return handle;
}

/** The channel over a loopback-only requester, signing at the fake clock's time. */
function buildChannel(name = 'ops'): WebhookAlertChannel {
  const clock = new FakeClock(new Date('2026-12-19T10:00:00.000Z'));
  return new WebhookAlertChannel(
    name,
    config,
    new LoopbackOnlyHttpRequester(new NodeHttpRequester(clock)),
    clock,
  );
}

/** A check result; `a` failed at its second step, the rest passed. */
function buildCheck(name: string, status: MonitorCheckStatus): IMonitorCheckResult {
  const isFailed = status !== MonitorCheckStatus.passed;
  return {
    name,
    file: `${name}.monitor.yml`,
    status,
    attempts: 1,
    maxAttempts: 1,
    durationMs: 5,
    steps: isFailed
      ? [
          {
            index: 1,
            label: 'GET /health',
            status: MonitorStepStatus.failed,
            failure: null,
            request: null,
            response: null,
            assertions: [
              {
                description: 'status',
                status: MonitorStepStatus.failed,
                expected: '200',
                actual: '503',
              },
            ],
            extracted: [],
            logLines: [],
            scriptsRun: 0,
            scriptsPassed: 0,
          },
        ]
      : [],
    recovered: false,
    missedRuns: 0,
    overlapSkipped: 0,
  };
}

/** The transition of check `a` on its first failing run. */
const firstFailure: ICheckTransition = {
  checkName: 'a',
  isRecovered: false,
  isNewlyFailing: true,
  failedRuns: 0,
  failingSince: new Date('2026-12-19T09:59:00.000Z'),
  missedRuns: 0,
  lastRunAt: null,
  gapMs: null,
  intervalMs: null,
};

/** A scope over checks `a` (failed), `b` (recovered), `c` (missed runs) and `d` (passed, every-run). */
function buildScope(
  environment: Readonly<Record<string, string>>,
  modes: readonly MonitorNotifyMode[] = [
    MonitorNotifyMode.failures,
    MonitorNotifyMode.failures,
    MonitorNotifyMode.failures,
    MonitorNotifyMode.failures,
  ],
  transitionsOfA: readonly ICheckTransition[] = [firstFailure],
): IAlertScope {
  const report: IMonitorRunReport = {
    schemaVersion: 1,
    runId: 'run-1',
    location: 'default',
    label: 'nightly',
    startedAt: '2026-12-19T09:59:00.000Z',
    finishedAt: '2026-12-19T10:00:00.000Z',
    isFailing: true,
    checks: [
      buildCheck('a', MonitorCheckStatus.failed),
      buildCheck('b', MonitorCheckStatus.passed),
      buildCheck('c', MonitorCheckStatus.passed),
      buildCheck('d', MonitorCheckStatus.passed),
    ],
    notifications: [],
    diagnostics: [],
  };
  const quiet = {
    isNewlyFailing: false,
    failedRuns: 0,
    failingSince: null,
    lastRunAt: null,
    gapMs: null,
    intervalMs: null,
  };
  return {
    report,
    transitions: [
      ...transitionsOfA,
      {
        ...quiet,
        checkName: 'b',
        isRecovered: true,
        missedRuns: 0,
        failedRuns: 3,
        failingSince: new Date('2026-12-18T00:00:00.000Z'),
      },
      { ...quiet, checkName: 'c', isRecovered: false, missedRuns: 2 },
    ],
    previous: { schemaVersion: 1, checks: [] },
    checkNames: ['a', 'b', 'c', 'd'],
    notifyModes: modes,
    links: {
      viewRunUrl: 'https://ci.example.test/run/1',
      editCheckBaseUrl: null,
      editCheckPaths: new Map(),
      reportPath: null,
      runnerLabel: 'GitHub Actions',
      environmentName: null,
      redactionSet: { secrets: [] },
    },
    environment,
  };
}

/** The event at `index` of a plan. */
function requireEvent(events: readonly IAlertEvent[], index = 0): IAlertEvent {
  const event = events[index];
  if (event === undefined) {
    throw new Error(`no event ${index} was planned`);
  }
  return event;
}

describe('WebhookAlertChannel (F48, M17 task 1222)', () => {
  it('sends one event per check change and run.completed under every-run', () => {
    const channel = buildChannel();
    const plain = channel.planEvents(buildScope({}));
    expect(plain.map(({ kind, checks }) => [kind, checks])).toEqual([
      [AlertEventKind.failed, ['a']],
      [AlertEventKind.recovered, ['b']],
      [AlertEventKind.missedRuns, ['c']],
    ]);
    const everyRun = channel.planEvents(
      buildScope({}, [
        MonitorNotifyMode.failures,
        MonitorNotifyMode.failures,
        MonitorNotifyMode.failures,
        MonitorNotifyMode.everyRun,
      ]),
    );
    expect(everyRun.map(({ kind }) => kind)).toEqual([
      AlertEventKind.failed,
      AlertEventKind.recovered,
      AlertEventKind.missedRuns,
      AlertEventKind.run,
    ]);
  });

  it('sends check.failed on the change to failing only, not on a repeat failing run', () => {
    const channel = buildChannel();
    const repeat = channel.planEvents(buildScope({}, undefined, []));
    expect(repeat.map(({ kind }) => kind)).toEqual([
      AlertEventKind.recovered,
      AlertEventKind.missedRuns,
    ]);
    const first = channel.planEvents(buildScope({}));
    expect(first.map(({ kind, checks }) => [kind, checks])[0]).toEqual([
      AlertEventKind.failed,
      ['a'],
    ]);
  });

  it('signs id.timestamp.body so a reference verifier accepts what is posted', async () => {
    const receiver = await startReceiver([200]);
    const channel = buildChannel();
    const scope = buildScope({ HOOK: `${receiver.origin}/hook`, SIGNING: secret });
    const event = requireEvent(channel.planEvents(scope));
    const outcome = await channel.deliver(event, signal);
    expect(outcome).toEqual({
      isDelivered: true,
      isAttempted: true,
      isRetryable: false,
      retryAfterMs: null,
      httpStatus: 200,
      reason: null,
    });
    const [posted] = receiver.listRecordedRequests();
    const headers = posted?.headers ?? {};
    const body = JSON.parse(posted?.body ?? '') as IWebhookEventBody;
    expect(headers['webhook-id']).toBe(body.id);
    expect(headers['content-type']).toBe('application/json');
    expect(headers['webhook-timestamp']).toBe(
      String(Date.parse('2026-12-19T10:00:00.000Z') / 1000),
    );
    const expected = createHmac('sha256', Buffer.from(secret.slice(6), 'base64'))
      .update(`${headers['webhook-id']}.${headers['webhook-timestamp']}.${posted?.body}`)
      .digest('base64');
    expect(headers['webhook-signature']).toBe(`v1,${expected}`);
    expect(body.type).toBe(WebhookEventType.checkFailed);
    expect(body.data).toEqual({
      runId: 'run-1',
      location: 'default',
      label: 'nightly',
      check: {
        name: 'a',
        status: MonitorCheckStatus.failed,
        failureSummary: 'status: expected 200, got 503',
        step: 'GET /health',
        attempts: 1,
        failingSince: '2026-12-19T09:59:00.000Z',
        missedRuns: 0,
      },
      reportLocation: 'https://ci.example.test/run/1',
    });
    const scanned = sentinels.scanTexts([posted?.body ?? '', JSON.stringify(headers)]);
    expect(scanned).toEqual([]);
    expect(`${posted?.body}${JSON.stringify(headers)}`).not.toContain(secret);
  });

  it('keeps webhook-id across retries and gives every event of a run its own', async () => {
    const receiver = await startReceiver([500, 200, 200, 200, 200]);
    const channel = buildChannel();
    const scope = buildScope({ HOOK: `${receiver.origin}/hook`, SIGNING: secret }, [
      MonitorNotifyMode.failures,
      MonitorNotifyMode.failures,
      MonitorNotifyMode.failures,
      MonitorNotifyMode.everyRun,
    ]);
    const events = channel.planEvents(scope);
    const first = await channel.deliver(requireEvent(events), signal);
    expect(first).toMatchObject({ isDelivered: false, isRetryable: true, httpStatus: 500 });
    await channel.deliver(requireEvent(events), signal);
    for (const event of events.slice(1)) {
      await channel.deliver(event, signal);
    }
    const ids = receiver.listRecordedRequests().map(({ headers }) => headers['webhook-id']);
    expect(ids[0]).toBe(ids[1]);
    expect(new Set(ids).size).toBe(events.length);
  });

  it('refuses a 400, retries a 429 with its Retry-After, and retries a network failure', async () => {
    const receiver = await scriptedServer.start([
      {
        method: 'POST',
        path: '/hook',
        responses: [
          { action: ScriptedAction.respond, status: 400, rawBody: 'no' },
          {
            action: ScriptedAction.respond,
            status: 429,
            headers: { 'retry-after': '3' },
            rawBody: 'slow',
          },
        ],
      },
    ]);
    stops.push(() => receiver.stop());
    const channel = buildChannel();
    const event = requireEvent(
      channel.planEvents(buildScope({ HOOK: `${receiver.origin}/hook`, SIGNING: secret })),
    );
    expect(await channel.deliver(event, signal)).toMatchObject({
      isDelivered: false,
      isRetryable: false,
      httpStatus: 400,
      reason: 'The webhook answered HTTP 400',
    });
    expect(await channel.deliver(event, signal)).toMatchObject({
      isRetryable: true,
      retryAfterMs: 3000,
      httpStatus: 429,
    });
    const unreachable = requireEvent(
      channel.planEvents(buildScope({ HOOK: 'http://127.0.0.1:1/hook', SIGNING: secret })),
    );
    expect(await channel.deliver(unreachable, signal)).toMatchObject({
      isAttempted: true,
      isDelivered: false,
      isRetryable: true,
      httpStatus: null,
    });
  });

  it('is not attempted, naming the variable, when the url or the secret is unusable', async () => {
    const channel = buildChannel();
    const event = requireEvent(channel.planEvents(buildScope({})));
    const environments: ReadonlyArray<Readonly<Record<string, string>>> = [
      {},
      { HOOK: 'http://127.0.0.1:9/hook' },
      { HOOK: 'http://127.0.0.1:9/hook', SIGNING: 'MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw' },
      { HOOK: 'http://127.0.0.1:9/hook', SIGNING: 'whsec_not base64!' },
    ];
    const reasons = await Promise.all(
      environments.map(async (environment) => {
        const scoped = { ...event, scope: { ...event.scope, environment } };
        const outcome = await channel.deliver(scoped, signal);
        expect(outcome.isAttempted).toBe(false);
        return outcome.reason;
      }),
    );
    expect(reasons).toEqual([
      'webhook url names HOOK, which is not set or empty',
      'webhook secret names SIGNING, which is not set or empty',
      'webhook secret SIGNING is not whsec_ followed by base64',
      'webhook secret SIGNING is not whsec_ followed by base64',
    ]);
  });

  it('names the config field when the url or the secret is not an env reference', async () => {
    const clock = new FakeClock();
    const channel = new WebhookAlertChannel(
      'ops',
      { url: 'https://x.example.test', secret: '{{env.SIGNING}}' },
      new LoopbackOnlyHttpRequester(new NodeHttpRequester(clock)),
      clock,
    );
    const event = requireEvent(channel.planEvents(buildScope({ SIGNING: secret })));
    expect((await channel.deliver(event, signal)).reason).toBe(
      'webhook url is not an {{env.NAME}} reference',
    );
  });

  it('never puts the url or the secret in a reason', async () => {
    const url = `http://127.0.0.1:1/${sentinels.values[1] ?? ''}`;
    const channel = buildChannel();
    const event = requireEvent(channel.planEvents(buildScope({ HOOK: url, SIGNING: secret })));
    const outcome = await channel.deliver(event, signal);
    expect(outcome.isDelivered).toBe(false);
    expect(sentinels.scanTexts([outcome.reason ?? ''])).toEqual([]);
    expect(outcome.reason ?? '').not.toContain(secret);
  });
});
