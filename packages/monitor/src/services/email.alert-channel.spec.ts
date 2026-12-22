import { afterEach, describe, expect, it, vi } from 'vitest';

import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorNotifyMode } from '../enums/monitor-notify-mode.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { IAlertEvent } from '../interfaces/i-alert-event.js';
import type { IAlertScope } from '../interfaces/i-alert-scope.js';
import type { IMailMessage } from '../interfaces/i-mail-message.js';
import type { IMailSendOutcome } from '../interfaces/i-mail-send-outcome.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorStepResult } from '../interfaces/i-monitor-step-result.js';
import type { IMailTransport } from '../ports/mail-transport.port.js';
import { SecretSentinelScanner } from '../test-support/secret-sentinel.spec-support.js';
import { EmailAlertChannel } from './email.alert-channel.js';

const smtpReference = '{{env.SMTP_URL}}';
const smtpUrl = 'smtp://relay-user:sk_live_SENTINEL_1@relay.example.test:587';
const scanner = new SecretSentinelScanner();

/** An in-memory transport: records each message and answers with the outcome it was given. */
class RecordingMailTransport implements IMailTransport {
  readonly sent: IMailMessage[] = [];

  constructor(private readonly outcome: IMailSendOutcome) {}

  send(message: IMailMessage): Promise<IMailSendOutcome> {
    this.sent.push(message);
    return Promise.resolve(this.outcome);
  }
}

const delivered: IMailSendOutcome = {
  isDelivered: true,
  replyCode: null,
  isPermanent: false,
  reason: null,
};

function failedStep(excerpt: string): IMonitorStepResult {
  return {
    index: 1,
    label: 'Create <widget>',
    status: MonitorStepStatus.failed,
    failure: null,
    request: { method: 'GET', url: 'https://api.example.test/widgets' },
    response: { status: 500, timeMs: 45, sizeBytes: 16, excerpt },
    assertions: [
      {
        description: 'status',
        status: MonitorStepStatus.failed,
        expected: 'equals 201',
        actual: '500',
      },
    ],
    extracted: [],
    logLines: [],
    scriptsRun: 0,
    scriptsPassed: 0,
  };
}

function failedCheck(name: string, excerpt = '{"error":"boom"}'): IMonitorCheckResult {
  return {
    name,
    file: `monitors/${name}.monitor.yml`,
    status: MonitorCheckStatus.failed,
    attempts: 1,
    maxAttempts: 1,
    durationMs: 30,
    steps: [failedStep(excerpt)],
    recovered: false,
    missedRuns: 0,
    overlapSkipped: 0,
  };
}

function scopeOf(
  checks: IMonitorCheckResult[],
  environment: Readonly<Record<string, string>> = { SMTP_URL: smtpUrl },
): IAlertScope {
  return {
    report: {
      schemaVersion: 1,
      label: 'nightly',
      startedAt: '2026-12-11T10:00:00.000Z',
      finishedAt: '2026-12-11T10:00:05.000Z',
      isFailing: true,
      checks,
      notifications: [],
      diagnostics: [],
    },
    transitions: [],
    previousChecks: [],
    previous: { schemaVersion: 1, checks: [] },
    checkNames: checks.map(({ name }) => name),
    notifyModes: checks.map(() => MonitorNotifyMode.failures),
    links: {
      viewRunUrl: 'https://ci.example.test/acme/runs/42',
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

function channelOver(transport: IMailTransport): EmailAlertChannel {
  return new EmailAlertChannel(
    { smtp: smtpReference, from: 'monitor@acme.test', to: ['oncall@acme.test'] },
    () => transport,
  );
}

async function deliverRun(
  transport: IMailTransport,
  scope: IAlertScope,
): Promise<ReturnType<EmailAlertChannel['deliver']>> {
  const channel = channelOver(transport);
  const [event] = channel.planEvents(scope) as [IAlertEvent];
  return channel.deliver(event);
}

describe('EmailAlertChannel (F48, task 1220)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends the failure text as plain text', async () => {
    const transport = new RecordingMailTransport(delivered);
    const outcome = await deliverRun(transport, scopeOf([failedCheck('orders')]));
    expect(outcome.isDelivered).toBe(true);
    const [message] = transport.sent;
    expect(message?.from).toBe('monitor@acme.test');
    expect(message?.to).toEqual(['oncall@acme.test']);
    expect(message?.subject).toBe('Monitor run completed.');
    expect(message?.text).toContain('View full run (https://ci.example.test/acme/runs/42)');
    expect(message?.text).toContain('nightly: orders');
    expect(message?.text).toContain('Runner: GitHub Actions');
    expect(message?.text).toContain('failed at step 1 of 1: Create <widget>');
    expect(message?.text).not.toMatch(/[*`]|&lt;|<https?:/);
  });

  it('plans one message for the run and none when no check calls for one', () => {
    const channel = channelOver(new RecordingMailTransport(delivered));
    expect(channel.planEvents(scopeOf([failedCheck('b'), failedCheck('a')]))).toHaveLength(1);
    expect(channel.planEvents(scopeOf([failedCheck('b'), failedCheck('a')]))[0]?.checks).toEqual([
      'a',
      'b',
    ]);
    const passed = { ...failedCheck('ok'), status: MonitorCheckStatus.passed };
    expect(channel.planEvents(scopeOf([passed]))).toEqual([]);
  });

  it('records a 5xx SMTP reply as failed with the reply code', async () => {
    const transport = new RecordingMailTransport({
      isDelivered: false,
      replyCode: 554,
      isPermanent: true,
      reason: 'no service for you',
    });
    const outcome = await deliverRun(transport, scopeOf([failedCheck('orders')]));
    expect(outcome).toMatchObject({ isDelivered: false, isAttempted: true, isRetryable: false });
    expect(outcome.reason).toBe('SMTP 554: no service for you');
  });

  it('does not retry a permanent failure, such as an unusable SMTP URL', async () => {
    const transport = new RecordingMailTransport({
      isDelivered: false,
      replyCode: null,
      isPermanent: true,
      reason: 'not a plain smtp:// URL',
    });
    const outcome = await deliverRun(transport, scopeOf([failedCheck('orders')]));
    expect(outcome).toMatchObject({ isAttempted: true, isRetryable: false });
  });

  it('keeps asterisks of an excerpt and turns the card marks into plain text', async () => {
    const transport = new RecordingMailTransport(delivered);
    await deliverRun(transport, scopeOf([failedCheck('orders', '{"a*b*c": "x"}')]));
    expect(transport.sent[0]?.text).toContain('{"a*b*c": "x"}');
    expect(transport.sent[0]?.text).toContain('orders failed at step');
  });

  it('retries a 4xx reply and a network error', async () => {
    for (const replyCode of [451, null]) {
      const transport = new RecordingMailTransport({
        isDelivered: false,
        replyCode,
        isPermanent: false,
        reason: 'x',
      });
      const outcome = await deliverRun(transport, scopeOf([failedCheck('orders')]));
      expect(outcome.isRetryable).toBe(true);
    }
  });

  it('does not attempt a send when the SMTP URL is not set', async () => {
    const transport = new RecordingMailTransport(delivered);
    const outcome = await deliverRun(transport, scopeOf([failedCheck('orders')], {}));
    expect(outcome).toMatchObject({ isAttempted: false, isDelivered: false });
    expect(outcome.reason).toBe('SMTP URL names SMTP_URL, which is not set');
    expect(transport.sent).toEqual([]);
  });

  it('never prints the SMTP URL', async () => {
    const transport = new RecordingMailTransport({
      isDelivered: false,
      replyCode: 535,
      isPermanent: true,
      reason: `auth failed for ${smtpUrl}`,
    });
    const printed = [vi.spyOn(console, 'log'), vi.spyOn(console, 'error')];
    const outcome = await deliverRun(transport, scopeOf([failedCheck('orders')]));
    const everything = JSON.stringify([outcome, transport.sent, printed.map((s) => s.mock.calls)]);
    expect(everything).not.toContain(smtpUrl);
    expect(everything).not.toContain('sk_live_SENTINEL_1');
    expect(outcome.reason).toContain('{{env.SMTP_URL}}');
  });

  it('keeps the top line text and drops only its links from the subject', async () => {
    const transport = new RecordingMailTransport(delivered);
    const scope = scopeOf([failedCheck('orders')]);
    scope.links.viewRunUrl = null;
    scope.links.reportPath = '/tmp/run-42.html';
    scope.links.editCheckBaseUrl = 'https://github.example.test/acme/repo/blob/main';
    scope.links.editCheckPaths = new Map([
      ['monitors/orders.monitor.yml', 'monitors/orders.monitor.yml'],
    ]);
    await deliverRun(transport, scope);
    expect(transport.sent[0]?.subject).toBe(
      'Monitor run completed. Full report saved at /tmp/run-42.html.',
    );
  });

  it('keeps every planted secret out of the message text', async () => {
    const transport = new RecordingMailTransport(delivered);
    const secret = scanner.values[1] ?? '';
    const scope = scopeOf([failedCheck('orders', `leak ${secret}`)]);
    scope.links.redactionSet.secrets = [{ name: 'API_KEY', value: secret }];
    await deliverRun(transport, scope);
    expect(
      scanner.scanTexts(transport.sent.flatMap(({ subject, text }) => [subject, text])),
    ).toEqual([]);
  });
});
