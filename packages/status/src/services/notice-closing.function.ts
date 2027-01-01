import { countedDeliveriesSql } from '../constants/counted-deliveries.constant.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';

/**
 * Makes the statements that end everything people were still to be told, sending nothing (F50, design part 3 §16.2).
 *
 * @remarks
 * It is for a restored database: whatever waits in it, the lost server has probably sent since the backup, and nobody can tell.
 * So its deliveries are dropped, and no sender takes them. What is written afterwards is told as ever.
 *
 * @param atMs - the time now.
 * @returns the statements, for one batch, in this order.
 */
export function toNoticeClosing(atMs: number): IStatusStatement[] {
  return [
    {
      sql: `UPDATE delivery SET state = 'dropped', leaseUntil = NULL, reason = 'The page was restored from a backup.'
  WHERE state IN ('waiting', 'sending')`,
      values: [],
    },
    {
      sql: `UPDATE notice SET fannedOutAt = COALESCE(fannedOutAt, ?1), finishedAt = ?1,
    countsJson = COALESCE(countsJson, ${countedDeliveriesSql})
  WHERE finishedAt IS NULL`,
      values: [atMs],
    },
  ];
}
