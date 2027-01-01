import type { ISignUpSettings } from '../interfaces/i-sign-up-settings.js';
import type { IStatusEmailConfig } from '../interfaces/i-status-email-config.js';

/** What of `status.yml` says whether readers can sign up for emails. */
interface ISignUpConfig {
  /** Where they do. */
  subscriberUrl?: string | undefined;
  /** What sends the mail. */
  email?: Pick<IStatusEmailConfig, 'from' | 'smtpUrl'> | undefined;
}

/**
 * Finds the plain address of a sender.
 *
 * @param from - the sender, such as `Acme status <status@example.com>`.
 * @returns the address, such as `status@example.com`, in lower case.
 */
export function toPlainAddress(from: string): string {
  const address = /<([^<>]*)>\s*$/.exec(from)?.[1] ?? from;
  return address.trim().toLowerCase();
}

/**
 * Names what a test email proves: that this server signs the mail from this address (F50, design part 2 §10.2). Another address
 * or another server is another sender, whose mail may be signed differently.
 *
 * @param email - the `email` part of `status.yml`.
 * @returns the name, without the login.
 */
export function toMailSender({
  from,
  smtpUrl,
}: Pick<IStatusEmailConfig, 'from' | 'smtpUrl'>): string {
  const host = URL.canParse(smtpUrl) ? new URL(smtpUrl).hostname : '';
  return `${toPlainAddress(from)} ${host}`;
}

/**
 * Collects what the page needs to know for its sign-up.
 *
 * @param config - the parts of `status.yml` that are on.
 * @returns where readers sign up, and the sender; `undefined` without either.
 */
export function toSignUpSettings({
  email,
  subscriberUrl,
}: ISignUpConfig): ISignUpSettings | undefined {
  return email === undefined || subscriberUrl === undefined
    ? undefined
    : { subscriberUrl, mailSender: toMailSender(email) };
}
