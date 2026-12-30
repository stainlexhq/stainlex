import { buildSmtpTransportOptions } from '@stainlex/monitor-runners';
import {
  type IStatusEmailConfig,
  type IStatusMail,
  type IStatusMailer,
  type IStatusMailOutcome,
  mailRules,
  StatusMailVerdict,
  toSafeText,
} from '@stainlex/status';
import {
  createTransport,
  type SMTPPoolOptions,
  type SMTPPoolSentMessageInfo,
  type SMTPTransportOptions,
  type Transporter,
} from 'nodemailer';

import type { ISmtpStatusMailerOptions } from '../interfaces/i-smtp-status-mailer-options.js';
import { resolveSmtpVerdict } from './smtp-verdict.function.js';

/**
 * How long a connection stays open with nothing to send. It is less than providers wait before they close it, and it holds up
 * the end of the process no longer than this.
 */
const idleTimeoutMs = 5_000;

/** How long the server may be silent while only the login is tried: the doctor waits for no check much longer. */
const loginTimeoutMs = 8_000;

/** What there is to say of a `smtpUrl` that names no server. */
const unusableAddress: IStatusMailOutcome = {
  verdict: StatusMailVerdict.pause,
  reason: 'email.smtpUrl is not a plain smtp:// or smtps:// address without a query string',
};

/** One plain address and nothing beside it: a list, a name or a comment could turn one message into several. */
const oneAddressPattern = /^[^\s<>()[\],;:"@]+@[^\s<>()[\],;:"@]+$/u;

/**
 * Sends the status page's email over SMTP, with `nodemailer` and the monitor's transport options (F50, design part 1
 * §3).
 *
 * @remarks
 * TLS or nothing: a server that offers none, or whose certificate is not trusted, gets neither the login nor the message.
 * What a failure means for this message and for the others is `resolveSmtpVerdict`'s to say. A server that has the whole message and
 * then says nothing may have taken it: RFC 5321 §4.5.3.2.6 gives it ten minutes to answer, which nobody here can wait.
 *
 * The connections stay open for the next messages. `nodemailer` can put a message back in its line when a connection closes.
 * Here it may not: one call is one attempt, because only the caller knows whether anybody else has the message by now.
 */
export class SmtpStatusMailer implements IStatusMailer {
  private readonly transportOptions: SMTPTransportOptions | null;

  /** How long one message may take in all. */
  private readonly sendLimitMs: number;

  /** The sends whose message the server had as a whole, each by its signal, which no other send has. */
  private readonly wholeSends = new WeakSet<AbortSignal>();

  /** The open connections, made with the first message. */
  private transport: Transporter<SMTPPoolSentMessageInfo, SMTPPoolOptions> | null = null;

  /**
   * @param email - the `email` part of `status.yml`: the server with its login, the sender, and where answers go.
   * @param options - what a spec changes.
   */
  constructor(
    private readonly email: Pick<IStatusEmailConfig, 'smtpUrl' | 'from' | 'replyTo'>,
    private readonly options: ISmtpStatusMailerOptions = {},
  ) {
    this.sendLimitMs = options.sendLimitMs ?? mailRules.sendLimitMs;
    this.transportOptions = this.buildTransportOptions();
  }

  /** {@inheritDoc IStatusMailer.send} */
  async send(mail: IStatusMail): Promise<IStatusMailOutcome> {
    if (!oneAddressPattern.test(mail.to)) {
      return { verdict: StatusMailVerdict.never, reason: 'the recipient is not one email address' };
    }
    const { transportOptions } = this;
    if (transportOptions === null) {
      return unusableAddress;
    }
    this.transport ??= this.openTransport(transportOptions);
    const signal = AbortSignal.timeout(this.sendLimitMs);
    try {
      await this.transport.sendMail({
        from: this.email.from,
        replyTo: this.email.replyTo,
        to: { name: '', address: mail.to },
        subject: mail.subject,
        text: mail.text,
        messageId: mail.messageId,
        signal,
        html: mail.html,
        headers: { ...mail.headers },
      });
      return { verdict: StatusMailVerdict.accepted, reason: null };
    } catch (failure) {
      return {
        verdict: resolveSmtpVerdict(failure, mail.to, this.wholeSends.has(signal)),
        reason: this.describeFailure(failure, mail.to, transportOptions),
      };
    }
  }

  /**
   * Signs in to the server, and sends nothing, for `status doctor`.
   *
   * @returns whether the server takes our login; a refusal or a network error is the outcome, never a rejection.
   */
  async checkLogin(): Promise<IStatusMailOutcome> {
    const { transportOptions } = this;
    if (transportOptions === null) return unusableAddress;
    const transport = createTransport({
      ...transportOptions,
      connectionTimeout: loginTimeoutMs,
      greetingTimeout: loginTimeoutMs,
      socketTimeout: loginTimeoutMs,
    });
    try {
      await transport.verify();
      return { verdict: StatusMailVerdict.accepted, reason: null };
    } catch (failure) {
      return {
        verdict: StatusMailVerdict.pause,
        reason: this.describeFailure(failure, null, transportOptions),
      };
    } finally {
      transport.close();
    }
  }

  /** @returns the kept-open connections, none of them open yet. */
  private openTransport(
    options: SMTPTransportOptions,
  ): Transporter<SMTPPoolSentMessageInfo, SMTPPoolOptions> {
    const transport = createTransport({
      ...options,
      pool: true,
      maxConnections: mailRules.connectionCount,
      maxRequeues: 0,
      idleTimeout: idleTimeoutMs,
      // A send that is given up ends at once: what waits in the socket must not go out later.
      socketCloseTimeout: 0,
    });
    transport.use('stream', (mail, done) => {
      const { signal } = mail.data;
      mail.message.processFunc((body) => {
        // The body ends once the server has asked for it and all of it is on its way.
        if (signal !== undefined) body.once('end', () => this.wholeSends.add(signal));
        return body;
      });
      done();
    });
    return transport;
  }

  /** @returns the monitor's options, with the certificate check on whatever the process says; `null` for an unusable URL. */
  private buildTransportOptions(): SMTPTransportOptions | null {
    const { trustedCa, timeoutMs } = this.options;
    const options = buildSmtpTransportOptions(this.email.smtpUrl, trustedCa);
    return options === null
      ? null
      : {
          ...options,
          // Said outright, because NODE_TLS_REJECT_UNAUTHORIZED=0 would switch the check off.
          tls: { ...options.tls, rejectUnauthorized: true },
          // The send limit ends a message. Ended before, one that a slow server still takes would count as failed.
          socketTimeout: this.sendLimitMs,
          ...(timeoutMs === undefined
            ? {}
            : {
                connectionTimeout: timeoutMs,
                greetingTimeout: timeoutMs,
                socketTimeout: timeoutMs,
              }),
        };
  }

  /** @returns the failure's words, without any address, the login in any form it travels in, or the reader's name; there is none when only the login was tried. */
  private describeFailure(
    failure: unknown,
    to: string | null,
    { auth }: SMTPTransportOptions,
  ): string {
    if (!(failure instanceof Error)) {
      return 'the send failed';
    }
    const url = new URL(this.email.smtpUrl);
    const user = auth?.user ?? '';
    const password = auth?.pass ?? '';
    const secrets = [
      ...[
        this.email.smtpUrl,
        url.username,
        url.password,
        user,
        password,
        ...(to === null ? [] : [to]),
      ],
      ...[user, password, `\u0000${user}\u0000${password}`].map((text) =>
        Buffer.from(text).toString('base64'),
      ),
    ];
    const reason = toSafeText(failure.message, secrets);
    if (to === null) return reason;
    const readerName = to.slice(0, to.lastIndexOf('@')).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const readerNamePattern = new RegExp(
      `(?<![\\p{L}\\p{N}])${readerName}(?![\\p{L}\\p{N}])`,
      'giu',
    );
    return toSafeText(reason.replace(readerNamePattern, '[address]'));
  }
}
