import type { IClock } from '@stainlex/writer-kit';

import { countedDeliveriesSql } from '../constants/counted-deliveries.constant.js';
import { retentionBatchSize, retentionRules } from '../constants/retention-rules.constant.js';
import type { IRetentionRule } from '../interfaces/i-retention-rule.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import { toSubscriberDeletion } from './subscriber-deletion.function.js';

/**
 * Deletes the rows that have been kept for long enough (F50, design part 3 §16.4). It touches nothing that is, or ever was,
 * on the page.
 *
 * @remarks
 * The rows of each rule go in a batch of their own, so the database is locked for a moment only.
 */
export class RetentionService {
  /**
   * @param store - the store of the open database.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly store: Pick<IStatusStore, 'outsideWrites'>,
    private readonly clock: IClock,
  ) {}

  /**
   * Deletes one batch of old rows of every kind.
   *
   * @param pageId - the page whose change log is cleaned; `null` before there is one.
   * @returns whether more may be left, so that it is worth calling again.
   */
  async deleteOldRows(pageId: string | null): Promise<boolean> {
    const nowMs = this.clock.now().getTime();
    const { change: changeRule, delivery: deliveryRule, ...ownTimeRules } = retentionRules;
    const batches = [
      toDeliveryDeletion(nowMs - deliveryRule.keptMs),
      ...Object.values(ownTimeRules).map((rule) => toDeletion(rule, nowMs)),
    ];
    const deletedCounts: number[] = [];
    for (const statements of batches) {
      const counts = await this.store.outsideWrites.write(statements);
      deletedCounts.push(counts.at(-1) ?? 0);
    }
    if (pageId !== null) {
      const untilMs = nowMs - changeRule.keptMs;
      deletedCounts.push(
        await this.store.outsideWrites.deleteOldChanges(pageId, untilMs, retentionBatchSize),
      );
    }
    return deletedCounts.some((count) => count === retentionBatchSize);
  }
}

/** @returns the statements that delete a batch of the old rows of a rule. The last one's count is their number. */
function toDeletion(rule: IRetentionRule, nowMs: number): IStatusStatement[] {
  const { table, keyColumn, timeColumn, keptMs, onlyWhere } = rule;
  const condition =
    onlyWhere === undefined ? '' : `${onlyWhere.column} = '${onlyWhere.value}' AND `;
  const oldRows: IStatusStatement = {
    sql: `SELECT ${keyColumn} FROM ${table} WHERE ${condition}${timeColumn} <= ?1 ORDER BY ${keyColumn} LIMIT ?2`,
    values: [nowMs - keptMs, retentionBatchSize],
  };
  if (table === 'subscriber') return toSubscriberDeletion(oldRows);
  return [
    { sql: `DELETE FROM ${table} WHERE ${keyColumn} IN (${oldRows.sql})`, values: oldRows.values },
  ];
}

/**
 * Makes the statements that delete a batch of old deliveries.
 *
 * @remarks
 * A notice that was finished has its counts. One that never was gets them here, from all its rows, before the first goes.
 *
 * @param untilMs - the time of the youngest notice whose deliveries go.
 * @returns the statements, for one batch. The last one's count is the number of deliveries.
 */
function toDeliveryDeletion(untilMs: number): IStatusStatement[] {
  return [
    {
      sql: `UPDATE notice SET countsJson = ${countedDeliveriesSql}
  WHERE createdAt <= ?1 AND countsJson IS NULL AND EXISTS (SELECT 1 FROM delivery WHERE noticeId = notice.id)`,
      values: [untilMs],
    },
    {
      sql: `DELETE FROM delivery WHERE rowid IN (
  SELECT rowid FROM delivery WHERE noticeId IN (SELECT id FROM notice WHERE createdAt <= ?1) LIMIT ?2)`,
      values: [untilMs, retentionBatchSize],
    },
  ];
}
