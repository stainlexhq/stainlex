import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';

import type { IMailMessage, IMailSendOutcome } from '@stainlex/monitor';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { startLoopbackSmtpRelay } from './loopback-smtp-relay.spec-support.js';
import { NodemailerMailTransport } from './nodemailer.mail-transport.js';
import { testOnlySmtpCertificate } from './test-only-smtp-tls.spec-support.js';

/** The variable the specs' channel names for its SMTP URL. */
const smtpUrlEnvName = 'STAINLEX_SPEC_SMTP_URL';

/** A password distinctive enough that any leak of it is a match. */
const smtpPassword = 'sentinel-smtp-password-7f3a';

const message: IMailMessage = {
  from: 'monitor@acme.test',
  to: ['oncall@acme.test'],
  subject: 'acme-orders failed',
  text: 'step 2 failed',
};

/** The variables the specs' transport reads, cleared after each spec. */
const environment = new Map<string, string>();

/** Reads the specs' environment, as the runtime binds its own reader. */
function readEnvironment(variableName: string): string | null {
  return environment.get(variableName) ?? null;
}

/** The servers a spec started, closed after it. */
const openServers: Server[] = [];

/** A running SMTP fake: where to reach it and what it was sent. */
interface ISmtpFake {
  port: number;
  received: string[];
}

/**
 * Starts an in-process SMTP fake on 127.0.0.1 that greets with `greeting` and answers every later line with 500.
 *
 * @param greeting - the first line the fake writes, e.g. `554 no service`, or `220 fake ESMTP`.
 * @param extensionLines - the `EHLO` reply lines after `250-fake`; the last gets a `250 ` prefix.
 * @returns the loopback port and the commands the fake received.
 */
async function startSmtpFake(
  greeting: string,
  extensionLines: readonly string[] = [],
): Promise<ISmtpFake> {
  const received: string[] = [];
  const server = createServer((socket: Socket) => {
    socket.write(`${greeting}\r\n`);
    socket.on('data', (chunk) => {
      const command = chunk.toString('utf8').trim();
      received.push(command);
      if (command.startsWith('EHLO')) {
        const lines = [
          '250-fake',
          ...extensionLines.map((line) => `250-${line}`),
          '250 SIZE 1000000',
        ];
        socket.write(`${lines.join('\r\n')}\r\n`);
      } else {
        socket.write('500 unexpected\r\n');
      }
    });
    socket.on('error', () => undefined);
  });
  openServers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { port: (server.address() as AddressInfo).port, received };
}

/**
 * Builds a transport whose channel names a variable holding a URL to the fake.
 *
 * @param port - the fake's port.
 * @returns the transport.
 */
function transportTo(port: number): NodemailerMailTransport {
  environment.set(smtpUrlEnvName, `smtp://relay-user:${smtpPassword}@127.0.0.1:${port}`);
  return new NodemailerMailTransport(smtpUrlEnvName, readEnvironment);
}

afterEach(async () => {
  environment.clear();
  vi.restoreAllMocks();
  await Promise.all(
    openServers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))),
  );
});

describe('NodemailerMailTransport', () => {
  it('records a 5xx SMTP reply as failed with the reply code', async () => {
    const fake = await startSmtpFake('554 5.3.2 no service for you');
    const outcome = await transportTo(fake.port).send(message);
    expect(outcome.isDelivered).toBe(false);
    expect(outcome.replyCode).toBe(554);
    expect(outcome.isPermanent).toBe(true);
    expect(outcome.reason).toContain('no service for you');
  });

  it('never prints the SMTP URL', async () => {
    const fake = await startSmtpFake(`554 denied for relay-user with ${smtpPassword}`);
    const printed = [
      vi.spyOn(console, 'log'),
      vi.spyOn(console, 'error'),
      vi.spyOn(console, 'warn'),
    ];
    const outcome = await transportTo(fake.port).send(message);
    expect(outcome.replyCode).toBe(554);
    const everything = JSON.stringify([outcome, ...printed.map((spy) => spy.mock.calls)]);
    expect(everything).not.toContain(smtpPassword);
  });

  it('keeps requireTLS and refuses a URL whose query string tries to switch it off', async () => {
    const fake = await startSmtpFake('220 fake ESMTP');
    environment.set(
      smtpUrlEnvName,
      `smtp://relay-user:${smtpPassword}@127.0.0.1:${fake.port}?requireTLS=false&socketTimeout=0&tls.rejectUnauthorized=false&logger=true`,
    );
    const outcome = await new NodemailerMailTransport(smtpUrlEnvName, readEnvironment).send(
      message,
    );
    expect(outcome).toMatchObject({ isDelivered: false, isPermanent: true });
    expect(outcome.reason).toContain(smtpUrlEnvName);
    expect(outcome.reason).not.toContain(smtpPassword);
    expect(fake.received).toEqual([]);
  });

  it('returns an outcome, never a rejection, for a password with a raw percent sign', async () => {
    const fake = await startSmtpFake('554 refused');
    environment.set(
      smtpUrlEnvName,
      `smtp://relay-user:p%zz-${smtpPassword}@127.0.0.1:${fake.port}`,
    );
    const outcome = await new NodemailerMailTransport(smtpUrlEnvName, readEnvironment).send(
      message,
    );
    expect(outcome).toMatchObject({ isDelivered: false, replyCode: 554 });
  });

  it('refuses a relay that offers no STARTTLS and sends nothing in clear', async () => {
    const fake = await startSmtpFake('220 fake ESMTP');
    const outcome = await transportTo(fake.port).send(message);
    expect(outcome.isDelivered).toBe(false);
    expect(outcome.isPermanent).toBe(true);
    expect(fake.received.some((command) => command.startsWith('MAIL FROM'))).toBe(false);
    expect(fake.received.some((command) => command.startsWith('AUTH'))).toBe(false);
  });

  it('names the variable, not a value, when the SMTP URL is not set', async () => {
    const outcome = await new NodemailerMailTransport(smtpUrlEnvName, readEnvironment).send(
      message,
    );
    expect(outcome).toEqual({
      isDelivered: false,
      replyCode: null,
      isPermanent: true,
      reason: `the environment variable ${smtpUrlEnvName} is not set or empty`,
    });
  });

  it('delivers one plain-text message over STARTTLS to every recipient', async () => {
    const relay = await startLoopbackSmtpRelay();
    environment.set(smtpUrlEnvName, `smtp://relay-user:${smtpPassword}@127.0.0.1:${relay.port}`);
    const transport = new NodemailerMailTransport(
      smtpUrlEnvName,
      readEnvironment,
      testOnlySmtpCertificate,
    );
    let outcome: IMailSendOutcome;
    try {
      outcome = await transport.send({
        ...message,
        to: ['oncall@acme.test', 'lead@acme.test'],
      });
    } finally {
      await relay.close();
    }
    expect(outcome).toEqual({
      isDelivered: true,
      replyCode: null,
      isPermanent: false,
      reason: null,
    });
    expect(relay.commands).toEqual(
      expect.arrayContaining([
        'STARTTLS',
        'MAIL FROM:<monitor@acme.test>',
        'RCPT TO:<oncall@acme.test>',
        'RCPT TO:<lead@acme.test>',
      ]),
    );
    expect(relay.messages).toHaveLength(1);
    const [received = ''] = relay.messages;
    expect(received).toContain('Subject: acme-orders failed');
    expect(received).toMatch(/Content-Type: text\/plain/i);
    expect(received).not.toMatch(/text\/html/i);
    expect(received).toContain('step 2 failed');
    expect(received).not.toContain(smtpPassword);
  });

  it('does not trust a self-signed relay, whatever the URL says', async () => {
    const relay = await startLoopbackSmtpRelay();
    environment.set(
      smtpUrlEnvName,
      `smtp://relay-user:${smtpPassword}@127.0.0.1:${relay.port}?tls.rejectUnauthorized=false&ignoreTLS=true`,
    );
    let withQuery: IMailSendOutcome;
    let withoutCa: IMailSendOutcome;
    try {
      withQuery = await new NodemailerMailTransport(smtpUrlEnvName, readEnvironment).send(message);
      environment.set(smtpUrlEnvName, `smtp://relay-user:${smtpPassword}@127.0.0.1:${relay.port}`);
      withoutCa = await new NodemailerMailTransport(smtpUrlEnvName, readEnvironment).send(message);
    } finally {
      await relay.close();
    }
    expect(withQuery).toMatchObject({ isDelivered: false, isPermanent: true });
    expect(withoutCa.isDelivered).toBe(false);
    expect(relay.messages).toEqual([]);
    expect(relay.commands.some((command) => command.startsWith('MAIL FROM'))).toBe(false);
    expect(relay.commands).not.toContain('AUTH');
  });
});
