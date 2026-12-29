import type { SMTPTransportOptions } from 'nodemailer';

/** Every SMTP timeout of one send, in milliseconds: connecting, the greeting and an idle socket (design §5.5). */
const smtpTimeoutMs = 30_000;

/**
 * Builds the options of an SMTP transport from a URL's parts, so nothing in the URL can weaken TLS, the timeouts or
 * logging (F48, M17 design §5.5; F50, design part 1 §3).
 *
 * @remarks
 * TLS is required: with `smtp://`, STARTTLS is always issued, and a relay that refuses it gets nothing in clear.
 *
 * @param smtpUrl - the resolved URL, `smtp://` or `smtps://`, with or without credentials.
 * @param trustedCa - a PEM certificate authority to trust instead of the system's, for a spec's self-signed relay.
 * @returns the options, with `requireTLS`, the timeouts and `logger`/`debug` off applied last; `null` when the URL
 *   does not parse, is not `smtp:` or `smtps:`, or carries a query string (nodemailer turns query keys into options).
 */
export function buildSmtpTransportOptions(
  smtpUrl: string,
  trustedCa?: string,
): SMTPTransportOptions | null {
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
    ...buildAuthOption(url),
    requireTLS: true,
    ...(trustedCa === undefined ? {} : { tls: { ca: trustedCa } }),
    connectionTimeout: smtpTimeoutMs,
    greetingTimeout: smtpTimeoutMs,
    socketTimeout: smtpTimeoutMs,
    logger: false,
    debug: false,
  };
}

/**
 * Percent-decodes a URL component, keeping it as written when it is not valid percent-encoding (a raw `%`).
 *
 * @param component - the username or password as the URL parser returns it.
 * @returns the decoded value, or `component` itself when decoding fails.
 */
export function decodeOrRaw(component: string): string {
  try {
    return decodeURIComponent(component);
  } catch {
    return component;
  }
}

/**
 * The `auth` option of a URL that carries a username.
 *
 * @param url - the parsed SMTP URL.
 * @returns the decoded credentials, or nothing when the URL has no username.
 */
function buildAuthOption(url: URL): Pick<SMTPTransportOptions, 'auth'> {
  return url.username === ''
    ? {}
    : { auth: { user: decodeOrRaw(url.username), pass: decodeOrRaw(url.password) } };
}
