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

/** The first SMTP reply code of a final refusal. */
const firstFinalReplyCode = 500;

/** The SMTP commands whose refusal is about this message or its reader. Any other is about us, and so about every message. */
const messageCommands: ReadonlySet<string> = new Set(['RCPT TO', 'DATA']);

/**
 * How long a connection stays open with nothing to send. It is less than providers wait before they close it, and it holds up
 * the end of the process no longer than this.
 */
const idleTimeoutMs = 5_000;

/** One plain address and nothing beside it: a list, a name or a comment could turn one message into several. */
const oneAddressPattern = /^[^\s<>()[\],;:"@]+@[^\s<>()[\],;:"@]+$/u;

/**
 * Sends the status page's email over SMTP, with `nodemailer` and the monitor's transport options (F50, design part 1
 * §3).
 *
 * @remarks
 * TLS or nothing: a server that offers none, or whose certificate is not trusted, gets neither the login nor the message.
 * A final refusal counts as `never` only when it is about this message. A refused login, sender or greeting is a fault of
 * the set-up, which a person can repair; the message is as good as before, so that is `tryLater`.
 *
 * The connections stay open for the next messages. `nodemailer` can put a message back in its line when a connection closes.
 * Here it may not: one call is one attempt, because only the caller knows whether anybody else has the message by now.
 */
export class SmtpStatusMailer implements IStatusMailer {
  private readonly transportOptions: SMTPTransportOptions | null;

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
    this.transportOptions = this.buildTransportOptions();
  }

  /** {@inheritDoc IStatusMailer.send} */
  async send(mail: IStatusMail): Promise<IStatusMailOutcome> {
    if (!oneAddressPattern.test(mail.to)) {
      return { verdict: StatusMailVerdict.never, reason: 'the recipient is not one email address' };
    }
    const { transportOptions } = this;
    if (transportOptions === null) {
      return {
        verdict: StatusMailVerdict.tryLater,
        reason: 'email.smtpUrl is not a plain smtp:// or smtps:// address without a query string',
      };
    }
    this.transport ??= this.openTransport(transportOptions);
    try {
      await this.transport.sendMail({
        from: this.email.from,
        replyTo: this.email.replyTo,
        to: { name: '', address: mail.to },
        subject: mail.subject,
        text: mail.text,
        messageId: mail.messageId,
        signal: AbortSignal.timeout(this.options.sendLimitMs ?? mailRules.sendLimitMs),
        html: mail.html,
        headers: { ...mail.headers },
      });
      return { verdict: StatusMailVerdict.accepted, reason: null };
    } catch (failure) {
      return {
        verdict: this.resolveVerdict(failure),
        reason: this.describeFailure(failure, mail, transportOptions),
      };
    }
  }

  /** @returns the kept-open connections, none of them open yet. */
  private openTransport(
    options: SMTPTransportOptions,
  ): Transporter<SMTPPoolSentMessageInfo, SMTPPoolOptions> {
    return createTransport({
      ...options,
      pool: true,
      maxConnections: mailRules.connectionCount,
      maxRequeues: 0,
      idleTimeout: idleTimeoutMs,
      // A send that is given up ends at once: what waits in the socket must not go out later.
      socketCloseTimeout: 0,
    });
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
          ...(timeoutMs === undefined
            ? {}
            : {
                connectionTimeout: timeoutMs,
                greetingTimeout: timeoutMs,
                socketTimeout: timeoutMs,
              }),
        };
  }

  /** @returns `never` for a final refusal of this message, else `tryLater`; unknown wording counts as temporary. */
  private resolveVerdict(failure: unknown): StatusMailVerdict {
    const isFinal =
      failure instanceof Error &&
      'responseCode' in failure &&
      typeof failure.responseCode === 'number' &&
      failure.responseCode >= firstFinalReplyCode &&
      'command' in failure &&
      typeof failure.command === 'string' &&
      messageCommands.has(failure.command);
    return isFinal ? StatusMailVerdict.never : StatusMailVerdict.tryLater;
  }

  /** @returns the failure's words, without any address, the login in any form it travels in, or the reader's name. */
  private describeFailure(
    failure: unknown,
    { to }: IStatusMail,
    { auth }: SMTPTransportOptions,
  ): string {
    if (!(failure instanceof Error)) {
      return 'the send failed';
    }
    const url = new URL(this.email.smtpUrl);
    const user = auth?.user ?? '';
    const password = auth?.pass ?? '';
    const secrets = [
      ...[this.email.smtpUrl, url.username, url.password, user, password, to],
      ...[user, password, `\u0000${user}\u0000${password}`].map((text) =>
        Buffer.from(text).toString('base64'),
      ),
    ];
    const readerName = to.slice(0, to.lastIndexOf('@')).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const readerNamePattern = new RegExp(
      `(?<![\\p{L}\\p{N}])${readerName}(?![\\p{L}\\p{N}])`,
      'giu',
    );
    return toSafeText(toSafeText(failure.message, secrets).replace(readerNamePattern, '[address]'));
  }
}
