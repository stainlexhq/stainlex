import type { IClock } from '@stainlex/writer-kit';

import type { SuppressionReason } from '../enums/suppression-reason.enum.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import { toSubscriberDeletion } from './subscriber-deletion.function.js';

/**
 * Deletes subscribers for good (F50, design part 2 §10.1): the row, their choice and whatever waits to be sent to them, all in
 * one batch. Only the keyed hash of the address stays, so that no old import brings them back.
 */
export class SuppressionService {
  /**
   * @param store - the store of the open status database.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly store: Pick<IStatusStore, 'outsideWrites'>,
    private readonly clock: IClock,
  ) {}

  /**
   * Deletes subscribers, whatever state they are in, and remembers their hashes.
   *
   * @param subscribers - a query that gives the id of each, as its only column.
   * @param reason - why.
   * @returns how many there were.
   */
  async deleteAndSuppress(
    subscribers: IStatusStatement,
    reason: SuppressionReason,
  ): Promise<number> {
    const { sql, values } = subscribers;
    const [atPlace, reasonPlace] = [values.length + 1, values.length + 2];
    const counts = await this.store.outsideWrites.write([
      {
        sql: `INSERT INTO suppression (addressHash, at, reason)
          SELECT addressHash, ?${String(atPlace)}, ?${String(reasonPlace)} FROM subscriber WHERE id IN (${sql})
          ON CONFLICT (addressHash) DO UPDATE SET at = excluded.at, reason = excluded.reason`,
        values: [...values, this.clock.now().getTime(), reason],
      },
      ...toSubscriberDeletion(subscribers),
    ]);
    return counts.at(-1) ?? 0;
  }
}
