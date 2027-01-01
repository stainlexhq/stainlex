import { type IStatusStatement, SubscriberChannel, SubscriberState } from '@stainlex/status';

import type { IKnownAddress } from '../interfaces/i-known-address.js';
import type { INewSubscriberSeed } from '../interfaces/i-new-subscriber-seed.js';
import type { ISignUpWish } from '../interfaces/i-sign-up-wish.js';

/** The person of an address, while they have never confirmed: after that nothing that anybody types changes anything. */
const openSubscriber = `SELECT id FROM subscriber
  WHERE pageId = ?1 AND channel = '${SubscriberChannel.email}' AND addressHash = ?2
    AND state = '${SubscriberState.unconfirmed}'`;

/**
 * Makes the statements that keep who wants to hear of what, until the person confirms it (F50, design part 2 §10.1).
 *
 * @param known - the address as the database knows it.
 * @param wish - the address, and what for.
 * @param seed - what a new row gets.
 * @returns the statements, for one batch with the mail that asks. Asked again, the same row starts anew: the last choice
 *   counts, and its token stays, so that the link of an earlier mail goes on working.
 */
export function toWishStatements(
  { addressHash, pageId }: Pick<IKnownAddress, 'addressHash' | 'pageId'>,
  { address, componentIds, isWholePage }: ISignUpWish,
  { consent, id, linkToken }: INewSubscriberSeed,
): IStatusStatement[] {
  return [
    {
      sql: `INSERT INTO subscriber
          (id, pageId, channel, address, addressHash, state, isWholePage, linkToken, createdAt, consentJson)
        VALUES (?1, ?2, '${SubscriberChannel.email}', ?3, ?4, '${SubscriberState.unconfirmed}', ?5, ?6, ?7, ?8)
        ON CONFLICT (pageId, channel, addressHash) DO UPDATE SET
          isWholePage = excluded.isWholePage, createdAt = excluded.createdAt, consentJson = excluded.consentJson
        WHERE state = '${SubscriberState.unconfirmed}'`,
      values: [
        ...[id, pageId, address, addressHash, isWholePage ? 1 : 0],
        ...[linkToken, consent.at, JSON.stringify(consent)],
      ],
    },
    {
      sql: `DELETE FROM subscriberComponent WHERE subscriberId IN (${openSubscriber})`,
      values: [pageId, addressHash],
    },
    {
      sql: `INSERT INTO subscriberComponent (subscriberId, componentId)
        SELECT person.id, component.id FROM (${openSubscriber}) AS person, component
        WHERE component.id IN (SELECT value FROM json_each(?3))`,
      values: [pageId, addressHash, JSON.stringify(componentIds)],
    },
  ];
}
