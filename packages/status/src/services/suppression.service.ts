import type { IClock } from '@stainlex/writer-kit';

import type { SuppressionReason } from '../enums/suppression-reason.enum.js';
import type { IChange } from '../interfaces/i-change.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import { toSubscriberDeletion } from './subscriber-deletion.function.js';

/**
 * Deletes subscribers for good (F50, design part 2 §10.1): the row, their choice and whatever waits to be sent to them, all in
 * one batch. Only the keyed hash of the address stays, so that no old import brings them back. Its time is never before they
 * confirmed, even when the clock was set back: a restore goes by the two.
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
    const counts = await this.store.outsideWrites.write(this.toStatements(subscribers, reason));
    return counts.at(-1) ?? 0;
  }

  /**
   * Does the same as a change of the team, in one batch with its row in the change log.
   *
   * @param change - who deletes whom. It names the subscriber by their id alone.
   * @param subscribers - a query that gives the id of each, as its only column.
   * @param reason - why.
   */
  async deleteLogged(
    change: IChange,
    subscribers: IStatusStatement,
    reason: SuppressionReason,
  ): Promise<void> {
    await this.store.outsideWrites.writeLogged(change, this.toStatements(subscribers, reason));
  }

  /** @returns the statements that keep the hashes and delete the rest. The last one's count is the number of subscribers. */
  private toStatements(
    subscribers: IStatusStatement,
    reason: SuppressionReason,
  ): IStatusStatement[] {
    const { sql, values } = subscribers;
    const [atPlace, reasonPlace] = [values.length + 1, values.length + 2];
    return [
      {
        sql: `INSERT INTO suppression (addressHash, at, reason)
          SELECT addressHash, max(?${String(atPlace)}, COALESCE(confirmedAt, createdAt)), ?${String(reasonPlace)}
          FROM subscriber WHERE id IN (${sql})
          ON CONFLICT (addressHash) DO UPDATE
            SET at = max(excluded.at, suppression.at), reason = excluded.reason, recordedAt = NULL`,
        values: [...values, this.clock.now().getTime(), reason],
      },
      ...toSubscriberDeletion(subscribers),
    ];
  }
}
