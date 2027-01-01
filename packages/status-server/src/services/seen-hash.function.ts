import type { SubscriberChannel } from '@stainlex/status';

/**
 * Names somebody of a list for {@link IArrivalRun.seenHashes}.
 *
 * @param channel - how they are told.
 * @param addressHash - the keyed hash of their address.
 * @returns the two in one text.
 */
export function toSeenHash(channel: SubscriberChannel, addressHash: string): string {
  return `${channel} ${addressHash}`;
}
