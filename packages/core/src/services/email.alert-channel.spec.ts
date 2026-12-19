import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';

import {
  EmailAlertChannel,
  MonitorCheckStatus,
  MonitorNotifyMode,
  type IAlertScope,
  type IMonitorCheckResult,
} from '@stainlex/monitor';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { EnvService } from './env.service.js';
import { NodemailerMailTransport } from './nodemailer.mail-transport.js';

const smtpPassword = 'sentinel-smtp-password-7f3a';
const openServers: Server[] = [];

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
    environment: { SPEC_SMTP_URL: smtpUrl },
  };
}

/** An SMTP fake on 127.0.0.1 whose greeting is a `554` refusal. It offers no TLS, so a delivery cannot be tested. */
async function startRefusingRelay(): Promise<number> {
  const server = createServer((socket: Socket) => {
    socket.write(`554 5.3.2 denied for relay-user with ${smtpPassword}\r\n`);
    socket.on('error', () => undefined);
  });
  openServers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return (server.address() as AddressInfo).port;
}

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(
    openServers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))),
  );
});

describe('EmailAlertChannel over NodemailerMailTransport (F48, task 1220)', () => {
  it('records a relay refusal as failed with the reply code, never printing the SMTP URL', async () => {
    const port = await startRefusingRelay();
    const smtpUrl = `smtp://relay-user:${smtpPassword}@127.0.0.1:${port}`;
    vi.stubEnv('SPEC_SMTP_URL', smtpUrl);
    const channel = new EmailAlertChannel(
      { smtp: '{{env.SPEC_SMTP_URL}}', from: 'monitor@acme.test', to: ['oncall@acme.test'] },
      (name) => new NodemailerMailTransport(name, new EnvService()),
    );
    const outcomes = await Promise.all(
      channel.planEvents(scopeTo(smtpUrl)).map((event) => channel.deliver(event)),
    );
    const outcome = outcomes[0];
    expect(outcomes).toHaveLength(1);
    expect(outcome).toMatchObject({ isDelivered: false, isAttempted: true, isRetryable: false });
    expect(outcome?.reason).toContain('SMTP 554');
    expect(JSON.stringify(outcome)).not.toContain(smtpPassword);
  });
});
