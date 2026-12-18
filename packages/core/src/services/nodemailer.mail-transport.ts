import type { IMailMessage, IMailSendOutcome, IMailTransport } from '@stainlex/monitor';
import { createTransport } from 'nodemailer';

import type { EnvService } from './env.service.js';

/** Every SMTP timeout of one send, in milliseconds: connecting, the greeting and an idle socket (design §5.5). */
const smtpTimeoutMs = 30_000;

/**
 * Sends a plain-text email through the SMTP relay named by one environment variable, with `nodemailer` (F48, M17
 * design §5.5, appendix §D.2).
 *
 * @remarks
 * One instance serves one email channel. The URL (`smtp://` or `smtps://` with credentials) is read from the
 * variable at send time and is never printed: it appears in no outcome, reason or log line. TLS is required, so a
 * relay that offers no STARTTLS is refused rather than sent to in clear.
 */
export class NodemailerMailTransport implements IMailTransport {
  /**
   * @param smtpUrlEnvName - the environment variable the channel names for its SMTP URL (`smtp: "{{env.NAME}}"`).
   * @param envService - the one reader of the process environment.
   */
  constructor(
    private readonly smtpUrlEnvName: string,
    private readonly envService: EnvService,
  ) {}

  /**
   * Makes one send of the message.
   *
   * @param message - the sender, the recipients, the subject and the plain text.
   * @returns delivered when the relay accepted it; otherwise the relay's reply code (`null` when no reply arrived)
   *   and a reason with the SMTP URL removed. An unset variable names the variable, never a value.
   */
  async send(message: IMailMessage): Promise<IMailSendOutcome> {
    const smtpUrl = this.envService.resolveSmtpUrl(this.smtpUrlEnvName);
    if (smtpUrl === null) {
      return {
        isDelivered: false,
        replyCode: null,
        reason: `the environment variable ${this.smtpUrlEnvName} is not set`,
      };
    }
    const transport = createTransport({
      url: smtpUrl,
      requireTLS: true,
      connectionTimeout: smtpTimeoutMs,
      greetingTimeout: smtpTimeoutMs,
      socketTimeout: smtpTimeoutMs,
    });
    try {
      await transport.sendMail({
        from: message.from,
        to: [...message.to],
        subject: message.subject,
        text: message.text,
      });
      return { isDelivered: true, replyCode: null, reason: null };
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
   * @returns the outcome that is not delivered, with the SMTP reply code when the relay sent one.
   */
  private toFailureOutcome(failure: unknown, smtpUrl: string): IMailSendOutcome {
    if (!(failure instanceof Error)) {
      return { isDelivered: false, replyCode: null, reason: 'the send failed' };
    }
    const replyCode =
      'responseCode' in failure && typeof failure.responseCode === 'number'
        ? failure.responseCode
        : null;
    return {
      isDelivered: false,
      replyCode,
      reason: this.redactCredentials(failure.message, smtpUrl),
    };
  }

  /**
   * Removes the SMTP URL and its password from a failure message.
   *
   * @param text - the failure message.
   * @param smtpUrl - the resolved URL.
   * @returns the text with each occurrence of the URL and of its password replaced.
   */
  private redactCredentials(text: string, smtpUrl: string): string {
    const password = URL.canParse(smtpUrl) ? decodeURIComponent(new URL(smtpUrl).password) : '';
    const withoutUrl = text.replaceAll(smtpUrl, '[smtp url]');
    return password === '' ? withoutUrl : withoutUrl.replaceAll(password, '[redacted]');
  }
}
