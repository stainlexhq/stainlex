import {
  EmailAlertChannel,
  MonitorCheckStatus,
  MonitorNotifyMode,
  type IAlertScope,
  type IDeliveryOutcome,
  type IMonitorCheckResult,
} from '@stainlex/monitor';
import { afterEach, describe, expect, it } from 'vitest';

import {
  startLoopbackSmtpRelay,
  type ILoopbackSmtpRelay,
} from './loopback-smtp-relay.spec-support.js';
import { NodemailerMailTransport } from './nodemailer.mail-transport.js';
import { testOnlySmtpCertificate } from './test-only-smtp-tls.spec-support.js';

const smtpPassword = 'sentinel-smtp-password-7f3a';
const smtpVariable = 'SPEC_SMTP_URL';
const relays: ILoopbackSmtpRelay[] = [];

const failedCheck: IMonitorCheckResult = {
  name: 'orders',
  file: 'monitors/orders.monitor.yml',
  status: MonitorCheckStatus.failed,
  attempts: 1,
  maxAttempts: 1,
  durationMs: 30,
  steps: [],
  recovered: false,
  missedRuns: 0,
  overlapSkipped: 0,
};

/** The scope of one failed check, with the relay's URL in the environment under `SPEC_SMTP_URL`. */
function scopeTo(smtpUrl: string): IAlertScope {
  return {
    report: {
      schemaVersion: 1,
      label: 'nightly',
      startedAt: '2026-12-11T10:00:00.000Z',
      finishedAt: '2026-12-11T10:00:05.000Z',
      isFailing: true,
      checks: [failedCheck],
      notifications: [],
      diagnostics: [],
    },
    transitions: [],
    previousChecks: [],
    previous: { schemaVersion: 1, checks: [] },
    checkNames: ['orders'],
    notifyModes: [MonitorNotifyMode.failures],
    links: {
      viewRunUrl: null,
      editCheckBaseUrl: null,
      editCheckPaths: new Map(),
      reportPath: null,
      runnerLabel: 'GitHub Actions',
      environmentName: null,
      redactionSet: { secrets: [] },
    },
    environment: { [smtpVariable]: smtpUrl },
  };
}

/** Delivers the run's events through a channel over the real transport, which trusts the test-only certificate. */
async function deliverTo(
  relay: ILoopbackSmtpRelay,
  trustedCa?: string,
): Promise<IDeliveryOutcome[]> {
  const smtpUrl = `smtp://relay-user:${smtpPassword}@127.0.0.1:${relay.port}`;
  const channel = new EmailAlertChannel(
    {
      smtp: `{{env.${smtpVariable}}}`,
      from: 'monitor@acme.test',
      to: ['oncall@acme.test', 'lead@acme.test'],
    },
    (name) => new NodemailerMailTransport(name, () => smtpUrl, trustedCa),
  );
  return outcomesOf(channel, scopeTo(smtpUrl));
}

/** Every planned event's outcome. */
function outcomesOf(channel: EmailAlertChannel, scope: IAlertScope): Promise<IDeliveryOutcome[]> {
  return Promise.all(channel.planEvents(scope).map((event) => channel.deliver(event)));
}

async function startRelay(): Promise<ILoopbackSmtpRelay> {
  const relay = await startLoopbackSmtpRelay();
  relays.push(relay);
  return relay;
}

afterEach(async () => {
  await Promise.all(relays.splice(0).map((relay) => relay.close()));
});

describe('EmailAlertChannel over NodemailerMailTransport (F48, task 1220)', () => {
  it('delivers the failure as one plain-text message to every recipient', async () => {
    const relay = await startRelay();
    const outcomes = await deliverTo(relay, testOnlySmtpCertificate);
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]).toMatchObject({ isDelivered: true, isAttempted: true, reason: null });
    expect(relay.commands).toEqual(
      expect.arrayContaining(['RCPT TO:<oncall@acme.test>', 'RCPT TO:<lead@acme.test>']),
    );
    const [received = ''] = relay.messages;
    expect(relay.messages).toHaveLength(1);
    expect(received).toContain('Subject: Monitor run completed.');
    expect(received).toMatch(/Content-Type: text\/plain/i);
    expect(received).toContain('nightly: orders');
    expect(received).not.toContain(smtpPassword);
  });

  it('records a relay that does not trust the certificate as failed, sending nothing', async () => {
    const relay = await startRelay();
    const outcomes = await deliverTo(relay);
    expect(outcomes[0]).toMatchObject({ isDelivered: false, isAttempted: true });
    expect(JSON.stringify(outcomes)).not.toContain(smtpPassword);
    expect(relay.messages).toEqual([]);
  });
});
