import { deliveryRules } from './delivery-rules.constant.js';

/** The longest pause. One that ends later than this from now was written by a clock that is wrong, and does not count. */
const longestPauseMs = Math.max(...deliveryRules.pauseMs);

/**
 * SQL for whether the row of `mailPause` stops the queue at a time (F50, design part 2 §10.2).
 *
 * @param nowSql - the placeholder of the time.
 * @returns the condition, for a statement on `mailPause`.
 */
export function toStoppingSql(nowSql: string): string {
  return `(mailPause.untilAt > ${nowSql} AND mailPause.untilAt <= ${nowSql} + ${String(longestPauseMs)})`;
}
