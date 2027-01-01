import type { IMailMessage, IMailSendOutcome, IMailTransport } from '@stainlex/monitor';
import { createTransport } from 'nodemailer';

import { buildSmtpTransportOptions, decodeOrRaw } from './smtp-transport-options.function.js';

/** The first SMTP reply code of a final refusal: a `5xx` is never retried. */
const firstPermanentReplyCode = 500;

/**
 * Sends a plain-text email through the SMTP relay named by one environment variable, with `nodemailer` (F48, M17
 * design §5.5, appendix §D.2).
 *
 * @remarks
 * One instance serves one email channel. The URL (`smtp://` or `smtps://` with credentials) is read from the
 * variable at send time and is never printed: it appears in no outcome, reason or log line. TLS is required (STARTTLS
 * is always issued), so a relay that refuses it or whose certificate is not trusted gets nothing sent in clear.
 */
export class NodemailerMailTransport implements IMailTransport {
  /**
   * @param smtpUrlEnvName - the environment variable the channel names for its SMTP URL (`smtp: "{{env.NAME}}"`).
   * @param readSmtpUrl - reads an environment variable's value: core binds its `EnvService`, the Lambda its function
   *   environment. An empty value counts as unset.
   * @param trustedCa - a PEM certificate authority to trust for the relay's STARTTLS certificate, for a spec's
   *   self-signed relay. Only the constructor can set it: nothing in the SMTP URL can change TLS.
   */
  constructor(
    private readonly smtpUrlEnvName: string,
    private readonly readSmtpUrl: (variableName: string) => string | null,
    private readonly trustedCa?: string,
  ) {}

  /**
   * Makes one send of the message.
   *
   * @param message - the sender, the recipients, the subject and the plain text.
   * @returns delivered when the relay accepted it; otherwise the relay's reply code (`null` when no reply arrived)
   *   and a reason with the SMTP URL removed. An unset variable names the variable, never a value.
   */
  async send(message: IMailMessage): Promise<IMailSendOutcome> {
    const smtpUrl = this.readSmtpUrl(this.smtpUrlEnvName);
    if (smtpUrl === null || smtpUrl === '') {
      return {
        isDelivered: false,
        replyCode: null,
        isPermanent: true,
        reason: `the environment variable ${this.smtpUrlEnvName} is not set or empty`,
      };
    }
    const options = buildSmtpTransportOptions(smtpUrl, this.trustedCa);
    if (options === null) {
      return {
        isDelivered: false,
        replyCode: null,
        isPermanent: true,
        reason: `the environment variable ${this.smtpUrlEnvName} is not a plain smtp:// or smtps:// URL without a query string`,
      };
    }
    const transport = createTransport(options);
    try {
      await transport.sendMail({
        from: message.from,
        to: [...message.to],
        subject: message.subject,
        text: message.text,
      });
      return { isDelivered: true, replyCode: null, isPermanent: false, reason: null };
    } catch (failure) {
      return this.toFailureOutcome(failure, smtpUrl);
    } finally {
      transport.close();
    }
  }

  /**
   * Maps a refused or failed send to its outcome.
   *
   * @param failure - what `nodemailer` threw.
   * @param smtpUrl - the resolved URL, scrubbed from the reason.
   * @returns the outcome that is not delivered, with the SMTP reply code when the relay sent one; permanent for a `5xx`
   *   reply only: a failed STARTTLS or an untrusted certificate carries no reply code, so it stays retryable.
   */
  private toFailureOutcome(failure: unknown, smtpUrl: string): IMailSendOutcome {
    if (!(failure instanceof Error)) {
      return { isDelivered: false, replyCode: null, isPermanent: false, reason: 'the send failed' };
    }
    const replyCode =
      'responseCode' in failure && typeof failure.responseCode === 'number'
        ? failure.responseCode
        : null;
    return {
      isDelivered: false,
      replyCode,
      isPermanent: (replyCode ?? 0) >= firstPermanentReplyCode,
      reason: this.redactCredentials(failure.message, smtpUrl),
    };
  }

  /**
   * Removes the SMTP URL and its password from a failure message.
   *
   * @param text - the failure message.
   * @param smtpUrl - the resolved URL.
   * @returns the text with each occurrence of the URL and of its password (as written and decoded) replaced.
   */
  private redactCredentials(text: string, smtpUrl: string): string {
    const rawPassword = URL.canParse(smtpUrl) ? new URL(smtpUrl).password : '';
    const secrets = [smtpUrl, rawPassword, decodeOrRaw(rawPassword)].filter(
      (secret) => secret !== '',
    );
    return secrets.reduce((redacted, secret) => redacted.replaceAll(secret, '[redacted]'), text);
  }
}
