import type { IMailMessage, IMailSendOutcome, IMailTransport } from '@stainlex/monitor';
import { createTransport, type SMTPTransportOptions } from 'nodemailer';

/** The smtp error code of a relay that offers no STARTTLS while TLS is required. */
const missingTlsErrorCode = 'EREQUIRETLS';

/** The first SMTP reply code of a final refusal: a `5xx` is never retried. */
const firstPermanentReplyCode = 500;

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
        reason: `the environment variable ${this.smtpUrlEnvName} is not set`,
      };
    }
    const options = this.buildTransportOptions(smtpUrl);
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
   *   reply or a relay without STARTTLS.
   */
  private toFailureOutcome(failure: unknown, smtpUrl: string): IMailSendOutcome {
    if (!(failure instanceof Error)) {
      return { isDelivered: false, replyCode: null, isPermanent: false, reason: 'the send failed' };
    }
    const replyCode =
      'responseCode' in failure && typeof failure.responseCode === 'number'
        ? failure.responseCode
        : null;
    const isMissingTls = 'code' in failure && failure.code === missingTlsErrorCode;
    return {
      isDelivered: false,
      replyCode,
      isPermanent: isMissingTls || (replyCode ?? 0) >= firstPermanentReplyCode,
      reason: this.redactCredentials(failure.message, smtpUrl),
    };
  }

  /**
   * Builds the transport options from the URL's parts, so nothing in the URL can weaken TLS, the timeouts or logging.
   *
   * @param smtpUrl - the resolved URL.
   * @returns the options, with `requireTLS`, the timeouts and `logger`/`debug` off applied last; `null` when the URL
   *   does not parse, is not `smtp:` or `smtps:`, or carries a query string (nodemailer turns query keys into options).
   */
  private buildTransportOptions(smtpUrl: string): SMTPTransportOptions | null {
    if (!URL.canParse(smtpUrl)) {
      return null;
    }
    const url = new URL(smtpUrl);
    const isSecure = url.protocol === 'smtps:';
    if ((!isSecure && url.protocol !== 'smtp:') || url.search !== '') {
      return null;
    }
    return {
      host: url.hostname.replace(/^\[|\]$/g, ''),
      port: url.port === '' ? (isSecure ? 465 : 587) : Number(url.port),
      secure: isSecure,
      ...this.buildAuthOption(url),
      requireTLS: true,
      ...this.buildTrustOption(),
      connectionTimeout: smtpTimeoutMs,
      greetingTimeout: smtpTimeoutMs,
      socketTimeout: smtpTimeoutMs,
      logger: false,
      debug: false,
    };
  }

  /**
   * The `tls` option that trusts the constructor's certificate authority, when it has one.
   *
   * @returns the option, or nothing so the system's authorities apply.
   */
  private buildTrustOption(): Pick<SMTPTransportOptions, 'tls'> {
    return this.trustedCa === undefined ? {} : { tls: { ca: this.trustedCa } };
  }

  /**
   * The `auth` option of a URL that carries a username.
   *
   * @param url - the parsed SMTP URL.
   * @returns the decoded credentials, or nothing when the URL has no username.
   */
  private buildAuthOption(url: URL): Pick<SMTPTransportOptions, 'auth'> {
    return url.username === ''
      ? {}
      : { auth: { user: this.decodeOrRaw(url.username), pass: this.decodeOrRaw(url.password) } };
  }

  /**
   * Percent-decodes a URL component, keeping it as written when it is not valid percent-encoding (a raw `%`).
   *
   * @param component - the username or password as the URL parser returns it.
   * @returns the decoded value, or `component` itself when decoding fails.
   */
  private decodeOrRaw(component: string): string {
    try {
      return decodeURIComponent(component);
    } catch {
      return component;
    }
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
    const secrets = [smtpUrl, rawPassword, this.decodeOrRaw(rawPassword)].filter(
      (secret) => secret !== '',
    );
    return secrets.reduce((redacted, secret) => redacted.replaceAll(secret, '[redacted]'), text);
  }
}
