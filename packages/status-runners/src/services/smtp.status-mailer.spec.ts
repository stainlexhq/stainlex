import {
  type ILoopbackSmtpRelay,
  startLoopbackSmtpRelay,
  testOnlySmtpCertificate,
} from '@stainlex/monitor-runners/test-support';
import {
  type IStatusMail,
  type IStatusMailOutcome,
  mailRules,
  StatusMailVerdict,
} from '@stainlex/status';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ISmtpStatusMailerOptions } from '../interfaces/i-smtp-status-mailer-options.js';
import { SmtpStatusMailer } from './smtp.status-mailer.js';

const user = 'relay-user';
const password = 'sentinel-pass%2Fword-7f3a';
const mail: IStatusMail = {
  to: 'anna.berg@example.com',
  subject: 'Payments are slow',
  text: 'We are looking into it.',
};
const { accepted, never, pause, tryLater, uncertain } = StatusMailVerdict;
const relays: ILoopbackSmtpRelay[] = [];

/** Sends the mail once to a new relay that answers as told. */
async function sendTo(
  replies: Record<string, string>,
  options: ISmtpStatusMailerOptions = { trustedCa: testOnlySmtpCertificate },
  sentMail: IStatusMail = mail,
): Promise<{ relay: ILoopbackSmtpRelay; outcome: IStatusMailOutcome }> {
  const relay = await startLoopbackSmtpRelay(replies);
  relays.push(relay);
  const smtpUrl = `smtp://${user}:${password}@127.0.0.1:${String(relay.port)}`;
  const mailer = new SmtpStatusMailer({ smtpUrl, from: 'Acme <status@example.com>' }, options);
  return { relay, outcome: await mailer.send(sentMail) };
}

/** Expects that a relay was given neither the login nor an address. */
function expectNothingInClear({ commands, messages }: ILoopbackSmtpRelay): void {
  expect(commands.filter((command) => /^(?:AUTH|MAIL|RCPT|DATA)/.test(command))).toEqual([]);
  expect(messages).toEqual([]);
}

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(relays.splice(0).map((relay) => relay.close()));
});

describe('SmtpStatusMailer (F50, task 1755)', () => {
  it('sends one message to one person', async () => {
    const { relay, outcome } = await sendTo({});

    expect(outcome).toEqual({ verdict: accepted, reason: null });
    expect(relay.commands).toContain('MAIL FROM:<status@example.com>');
    expect(relay.commands.filter((command) => command.startsWith('RCPT'))).toEqual([
      `RCPT TO:<${mail.to}>`,
    ]);
    expect(relay.messages).toEqual([expect.stringContaining('Subject: Payments are slow')]);
    expect(relay.messages[0]).toContain('We are looking into it.');
  });

  it('tries the login and sends nothing', async () => {
    const tryLogin = async (
      replies: Record<string, string>,
    ): Promise<[ILoopbackSmtpRelay, IStatusMailOutcome]> => {
      const relay = await startLoopbackSmtpRelay(replies);
      relays.push(relay);
      const smtpUrl = `smtp://${user}:${password}@127.0.0.1:${String(relay.port)}`;
      const email = { smtpUrl, from: 'status@example.com' };
      const options = { trustedCa: testOnlySmtpCertificate };
      return [relay, await new SmtpStatusMailer(email, options).checkLogin()];
    };
    const [relay, outcome] = await tryLogin({});
    expect(outcome).toEqual({ verdict: accepted, reason: null });
    expect(relay.commands.some((command) => command.startsWith('AUTH'))).toBe(true);
    expect(relay.commands.some((command) => command.startsWith('MAIL'))).toBe(false);

    const [, refused] = await tryLogin({ AUTH: `535 5.7.8 ${user} is not welcome` });
    expect(refused.verdict).toBe(pause);
    expect(refused.reason).toContain('535 5.7.8');
    expect(refused.reason).not.toContain(user);
    expect(
      await new SmtpStatusMailer({ smtpUrl: 'https://example.com', from: 'a@b.c' }).checkLogin(),
    ).toMatchObject({ verdict: pause });
  });

  it('names the address that answers go to, when the host has set one', async () => {
    const relay = await startLoopbackSmtpRelay({});
    relays.push(relay);
    const smtpUrl = `smtp://${user}:${password}@127.0.0.1:${String(relay.port)}`;
    const email = { smtpUrl, from: 'status@example.com', replyTo: 'Help <help@example.com>' };

    await new SmtpStatusMailer(email, { trustedCa: testOnlySmtpCertificate }).send(mail);

    expect(relay.messages[0]).toContain('Reply-To: Help <help@example.com>');
    expect((await sendTo({})).relay.messages[0]).not.toContain('Reply-To');
  });

  it('sends the headers by which a mail program leaves, whole and only when asked to', async () => {
    const address = `<https://status-mail.example.net/leave/${'x'.repeat(43)}>`;
    const headers = {
      'List-Unsubscribe': address,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    } as const;
    const { relay } = await sendTo({}, undefined, { ...mail, headers });

    const unfolded = relay.messages[0]?.replace(/\r\n[ \t]+/g, ' ').split('\r\n');
    expect(unfolded).toContain(`List-Unsubscribe: ${address}`);
    expect(unfolded).toContain('List-Unsubscribe-Post: List-Unsubscribe=One-Click');
    expect((await sendTo({})).relay.messages[0]).not.toContain('List-Unsubscribe');
  });

  it('uses TLS or refuses', async () => {
    const withoutTls = await sendTo({ EHLO: '250 loopback', STARTTLS: '502 not here' });
    expect(withoutTls.outcome.verdict).toBe(pause);
    expectNothingInClear(withoutTls.relay);

    const untrusted = await sendTo({}, {});
    expect(untrusted.outcome.verdict).toBe(pause);
    expect(untrusted.outcome.reason).toContain('certificate');
    expectNothingInClear(untrusted.relay);
  });

  it('checks the certificate even when the process says not to', async () => {
    vi.stubEnv('NODE_TLS_REJECT_UNAUTHORIZED', '0');

    const { relay, outcome } = await sendTo({}, {});

    expect(outcome.verdict).toBe(pause);
    expectNothingInClear(relay);
  });

  it.each([
    ['a full mailbox', { RCPT: '452 4.2.2 mailbox full' }, tryLater],
    ['a mailbox over its quota for good', { RCPT: '552 5.2.2 mailbox quota exceeded' }, tryLater],
    ['a reader who is made to wait', { RCPT: '450 4.7.1 greylisted' }, tryLater],
    ['an unknown reader', { RCPT: '550 5.1.1 no such user' }, never],
    ['an unknown reader without an enhanced code', { RCPT: '550 user not found' }, never],
    ['an unknown reader after the message', { message: '550 5.1.1 no such user' }, never],
    ['a final refusal in words nobody knows', { RCPT: '550 5.7.1 not permitted' }, tryLater],
    ['a refused message', { message: '554 5.6.0 refused' }, tryLater],
    ['"slow down" after the message', { message: '454 4.7.0 slow down' }, pause],
    ['the rate of Amazon SES', { message: '454 Throttling failure: Maximum sending rate' }, pause],
    ['the daily limit of Amazon SES', { MAIL: '454 Throttling failure: Daily message' }, pause],
    ['the daily limit of Gmail', { RCPT: '550 5.4.5 Daily user sending limit exceeded' }, pause],
    ['a server that hangs up', { RCPT: '421 4.7.0 try again later' }, pause],
    ['a login that is asked for late', { RCPT: '530 5.7.0 authentication required' }, pause],
    ['a refused login', { AUTH: '535 5.7.8 wrong password' }, pause],
    ['a refused sender', { MAIL: '553 5.7.1 sender not verified' }, pause],
    ['a server that is closed', { greeting: '554 no service' }, pause],
  ])('tells what a refusal is about: %s', async (_case, replies, verdict) => {
    const { outcome } = await sendTo(replies);

    expect(outcome.verdict).toBe(verdict);
    expect(outcome.reason).toContain(Object.values(replies)[0]?.slice(0, 3));
  });

  it.each([
    ['daily@corp.example', { RCPT: '550 5.1.1 <daily@corp.example>: User unknown' }, never],
    ['anna@daily.co', { RCPT: '550 5.1.1 anna@daily.co: Recipient address rejected' }, never],
    ['anna@daily.co', { RCPT: '550 User unknown at mx1.daily.co' }, never],
    ['anna@daily.co', { RCPT: '450 4.2.0 <anna@daily.co>: greylisted by mx.daily.co' }, tryLater],
    ['daily@corp.example', { RCPT: '450 4.2.0 daily is greylisted' }, tryLater],
    ['anna@slow-down.example', { message: '451 4.3.0 not now, slow-down.example' }, tryLater],
    ['daily@corp.example', { RCPT: '550 5.4.5 Daily user sending limit exceeded' }, pause],
  ])('reads no limit out of the address %s: %o', async (to, replies, verdict) => {
    expect((await sendTo(replies, undefined, { ...mail, to })).outcome.verdict).toBe(verdict);
  });

  it('gives up on a server that says nothing', async () => {
    const options = { trustedCa: testOnlySmtpCertificate, timeoutMs: 200 };
    const outcomes = [await sendTo({ greeting: '' }, options), await sendTo({ RCPT: '' }, options)];

    expect(outcomes.map(({ outcome }) => outcome.verdict)).toEqual([pause, pause]);
  });

  it('tries later when nobody answers at the address', async () => {
    const relay = await startLoopbackSmtpRelay();
    await relay.close();
    const smtpUrl = `smtp://127.0.0.1:${String(relay.port)}`;

    const outcome = await new SmtpStatusMailer({ smtpUrl, from: 'status@example.com' }).send(mail);

    expect(outcome.verdict).toBe(pause);
    expect(outcome.reason).toContain('ECONNREFUSED');
  });

  it('names no address, no reader and no login in a reason', async () => {
    const decoded = decodeURIComponent(password);
    const token = Buffer.from(`\u0000${user}\u0000${decoded}`).toString('base64');
    const { outcome } = await sendTo({
      RCPT: `550 5.1.1 <ANNA.BERG@example.com> anna.berg unknown; ${user} ${password} ${decoded} ${token} b@example.com`,
    });

    expect(outcome.verdict).toBe(never);
    expect(outcome.reason).toContain('unknown');
    expect(outcome.reason).not.toMatch(/anna|berg|example\.com|relay-user|sentinel|@/i);
    expect(outcome.reason).not.toContain(token);
  });

  it.each([
    'a@example.com, b@example.com',
    'Anna <a@example.com>',
    'a@example.com\r\nBcc: b@x.y',
    '',
  ])('refuses what is not one address: %j', async (to) => {
    const { relay, outcome } = await sendTo({}, undefined, { ...mail, to });

    expect(outcome).toEqual({ verdict: never, reason: 'the recipient is not one email address' });
    expect(relay.commands).toEqual([]);
  });

  it('keeps a line break in a subject out of the headers', async () => {
    const subject = 'Slow\r\nBcc: b@example.com';
    const { relay } = await sendTo({}, undefined, { ...mail, subject });

    expect(relay.messages[0]).not.toMatch(/^Bcc:/m);
    expect(relay.commands.filter((command) => command.startsWith('RCPT'))).toHaveLength(1);
  });

  it('refuses an address whose query string would change the transport', async () => {
    const smtpUrl = `smtp://${user}:${password}@127.0.0.1:1?requireTLS=false`;
    const outcome = await new SmtpStatusMailer({ smtpUrl, from: 'status@example.com' }).send(mail);

    expect(outcome.verdict).toBe(pause);
    expect(outcome.reason).toContain('email.smtpUrl');
    expect(outcome.reason).not.toContain(password);
  });

  /** Starts a relay, and gives it with a mailer that is used again and again. */
  async function openMailer(
    replies: Record<string, string> = {},
    options: ISmtpStatusMailerOptions = {},
  ): Promise<{ relay: ILoopbackSmtpRelay; mailer: SmtpStatusMailer }> {
    const relay = await startLoopbackSmtpRelay(replies);
    relays.push(relay);
    const smtpUrl = `smtp://${user}:${password}@127.0.0.1:${String(relay.port)}`;
    const email = { smtpUrl, from: 'status@example.com' };
    return {
      relay,
      mailer: new SmtpStatusMailer(email, { trustedCa: testOnlySmtpCertificate, ...options }),
    };
  }

  it('sends many messages over at most five connections, each with the id it was given', async () => {
    const { relay, mailer } = await openMailer();
    const mails = Array.from({ length: 40 }, (_, number) => ({
      ...mail,
      messageId: `first.p${String(number)}@status-mail.example.net`,
    }));
    const outcomes = await Promise.all(mails.map((one) => mailer.send(one)));

    expect(outcomes.every(({ verdict }) => verdict === accepted)).toBe(true);
    const ids = relay.messages.map((text) => /^Message-ID: <(.+)>$/im.exec(text)?.[1]);
    expect(ids.sort()).toEqual(mails.map(({ messageId }) => messageId).sort());
    expect(relay.commands.filter((command) => command === 'AUTH').length).toBeLessThanOrEqual(5);
  });

  it('never sends a message again by itself when its connection breaks', async () => {
    const { relay, mailer } = await openMailer({ message: '' });
    const sending = mailer.send(mail);
    await vi.waitFor(() => expect(relay.messages).toHaveLength(1));
    relay.dropConnections();

    // The server had all of it, so it may have been taken.
    expect((await sending).verdict).toBe(uncertain);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(relay.messages).toHaveLength(1);
  });

  it('says that a message may have arrived when the server has all of it and does not answer', async () => {
    const { relay, mailer } = await openMailer({ message: '' }, { sendLimitMs: 1_000 });
    const outcome = await mailer.send(mail);

    expect(outcome.verdict).toBe(uncertain);
    expect(relay.messages).toHaveLength(1);
  });

  it('waits as long as the send limit for a server that is slow to answer', async () => {
    const { mailer } = await openMailer();
    expect(mailer).toHaveProperty(['transportOptions', 'socketTimeout'], mailRules.sendLimitMs);
  });

  it('is over with a message after its time, and sends nothing of it later', async () => {
    const { relay, mailer } = await openMailer({ RCPT: '' }, { sendLimitMs: 300 });
    const outcome = await mailer.send(mail);

    expect(outcome.verdict).toBe(pause);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(relay.commands.filter((command) => command.startsWith('RCPT'))).toHaveLength(1);
    expect(relay.messages).toEqual([]);
  });
});
