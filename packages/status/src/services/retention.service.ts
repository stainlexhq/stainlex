import type { IClock } from '@stainlex/writer-kit';

import { retentionBatchSize, retentionRules } from '../constants/retention-rules.constant.js';
import type { IRetentionRule } from '../interfaces/i-retention-rule.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';

/**
 * Deletes the rows that have been kept for long enough (F50, design part 3 §16.4). It touches nothing that is, or ever was,
 * on the page.
 *
 * @remarks
 * Each table's rows go in a batch of their own, so the database is locked for a moment only.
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
   * @param pageId - the page whose change log is cleaned.
   * @returns whether more may be left, so that it is worth calling again.
   */
  async deleteOldRows(pageId: string): Promise<boolean> {
    const nowMs = this.clock.now().getTime();
    const { change: changeRule, ...plainRules } = retentionRules;
    const deletedCounts: number[] = [];
    for (const [table, rule] of Object.entries(plainRules)) {
      const statement = toDeletion(table, rule, nowMs);
      deletedCounts.push(...(await this.store.outsideWrites.write([statement])));
    }
    deletedCounts.push(
      await this.store.outsideWrites.deleteOldChanges(
        pageId,
        nowMs - changeRule.keptMs,
        retentionBatchSize,
      ),
    );
    return deletedCounts.some((count) => count === retentionBatchSize);
  }
}

/** @returns the statement that deletes a batch of a table's old rows. */
function toDeletion(
  table: string,
  { keyColumn, timeColumn, keptMs }: IRetentionRule,
  nowMs: number,
): IStatusStatement {
  return {
    sql: `DELETE FROM ${table} WHERE ${keyColumn} IN (SELECT ${keyColumn} FROM ${table} WHERE ${timeColumn} <= ?1 LIMIT ?2)`,
    values: [nowMs - keptMs, retentionBatchSize],
  };
}
