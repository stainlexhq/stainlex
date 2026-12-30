import type { IStatusEmailConfig } from '@stainlex/status';

import { toSubscriberAddress } from './subscriber-address.function.js';

/**
 * Finds the plain address of a sender.
 *
 * @param from - the sender, such as `Acme status <status@example.com>`.
 * @returns the address, such as `status@example.com`, in the one spelling that two of them can be compared in.
 */
export function toSenderAddress(from: string): string {
  const address = /<([^<>]*)>\s*$/.exec(from)?.[1] ?? from;
  return toSubscriberAddress(address) ?? address.trim().toLowerCase();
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
  return `${toSenderAddress(from)} ${host}`;
}
