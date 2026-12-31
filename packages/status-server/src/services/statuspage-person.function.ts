import { SubscriberChannel } from '@stainlex/status';

import type { IStatuspageSubscriber } from '../interfaces/i-statuspage-subscriber.js';
import { toSubscriberAddress } from './subscriber-address.function.js';

/**
 * Says how somebody at Statuspage is told.
 *
 * @param subscriber - the subscriber.
 * @returns the channel here; `null` for one whose address Statuspage does not give, such as Slack, and for one that nobody knows.
 */
export function findStatuspageChannel({
  endpoint,
  mode,
}: Pick<IStatuspageSubscriber, 'endpoint' | 'mode'>): SubscriberChannel | null {
  switch (mode) {
    case 'email':
      return SubscriberChannel.email;
    case 'sms':
      return SubscriberChannel.sms;
    case 'webhook':
      return SubscriberChannel.webhook;
    case 'teams':
      return (endpoint ?? '') === '' ? null : SubscriberChannel.teams;
    default:
      return null;
  }
}

/** @returns a telephone number: as Statuspage shows it when that begins with the code of the country, else with the country before it. */
function toPhoneAddress({
  display_phone_number: shown,
  phone_country: country,
  phone_number: number,
}: IStatuspageSubscriber): string {
  const typed = (shown ?? '').trim();
  if (typed.startsWith('+')) return `+${typed.replace(/\D/g, '')}`;
  return (number ?? '').trim() === '' ? '' : `${country ?? ''} ${number ?? ''}`.trim();
}

/**
 * Reads where somebody at Statuspage is told.
 *
 * @param subscriber - the subscriber.
 * @param channel - how they are told.
 * @returns the address in the one spelling the database has; `null` when it is missing or none.
 * @remarks UNCONFIRMED: how a telephone number is written there, since the trial had none (raw 18 §6).
 */
export function readStatuspageAddress(
  subscriber: IStatuspageSubscriber,
  channel: SubscriberChannel,
): string | null {
  if (channel === SubscriberChannel.email) return toSubscriberAddress(subscriber.email ?? '');
  const address =
    channel === SubscriberChannel.sms
      ? toPhoneAddress(subscriber)
      : (subscriber.endpoint ?? '').trim();
  return address === '' ? null : address;
}
