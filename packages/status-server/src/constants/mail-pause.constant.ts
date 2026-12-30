import { SubscriberChannel } from '@stainlex/status';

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

/**
 * SQL for whether a row of `delivery` has to wait for the end of a pause. When only one message has met trouble, the others go on:
 * all but those that have failed before, whose trouble it may be.
 *
 * @param nowSql - the placeholder of the time.
 * @returns the condition.
 */
export function toWaitingForPauseSql(nowSql: string): string {
  return `EXISTS (SELECT 1 FROM mailPause WHERE channel = '${SubscriberChannel.email}'
    AND ${toStoppingSql(nowSql)} AND (isForAll = 1 OR delivery.reason IS NOT NULL))`;
}

/** SQL for whether a message met trouble that may be about all of them, and none was taken since. */
export const isInDoubtSql = `EXISTS (SELECT 1 FROM mailPause WHERE channel = '${SubscriberChannel.email}')`;
