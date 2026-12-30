import { toPlainAddress } from '@stainlex/status';

import { toSubscriberAddress } from './subscriber-address.function.js';

/**
 * Finds the plain address of a sender, in the one spelling that two of them can be compared in.
 *
 * @param from - the sender, such as `Acme status <status@example.com>`.
 * @returns the address, such as `status@example.com`; its host as the DNS has it.
 */
export function toSenderAddress(from: string): string {
  const address = toPlainAddress(from);
  return toSubscriberAddress(address) ?? address;
}
