import {
  type IStatusStatement,
  SubscriberChannel,
  SubscriberState,
  SuppressionReason,
  toSubscriberDeletion,
} from '@stainlex/status';

import type { ILeaver } from '../interfaces/i-missing-people.js';

/** Every channel, so that the index by address is of use: without it each person who left reads all subscribers. */
export const allChannelsSql = Object.values(SubscriberChannel)
  .map((channel) => `'${channel}'`)
  .join(', ');

/**
 * Makes the statements that take out somebody who left elsewhere, and keep the hash of their address. They look once more: somebody may
 * have confirmed here a moment ago.
 *
 * @param pageId - the page.
 * @param leaver - who left.
 * @param brought - finds them here, if others brought them.
 * @param atMs - now.
 * @returns the statements, for one batch.
 */
export function toLeaverStatements(
  pageId: string,
  { addressHash }: Pick<ILeaver, 'addressHash'>,
  brought: IStatusStatement,
  atMs: number,
): IStatusStatement[] {
  return [
    ...toSubscriberDeletion(brought),
    {
      // Mail goes to nobody whose hash is there, so whoever is subscribed here on their own must not get one.
      sql: `INSERT INTO suppression (addressHash, at, reason) SELECT ?1, ?2, '${SuppressionReason.left}'
  WHERE NOT EXISTS (SELECT 1 FROM subscriber WHERE pageId = ?3 AND channel IN (${allChannelsSql})
    AND addressHash = ?1 AND state <> '${SubscriberState.unconfirmed}')
  ON CONFLICT DO NOTHING`,
      values: [addressHash, atMs, pageId],
    },
  ];
}
