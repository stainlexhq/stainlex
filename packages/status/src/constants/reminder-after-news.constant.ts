import { clockTimes } from './clock-times.constant.js';

/** For how long before a start people may have been told nothing of the downtime, or its reminder is skipped. */
const noNewsBeforeStartMs = clockTimes.remindBeforeMs + clockTimes.noReminderAfterNewsMs;

/**
 * Tells whether the reminder of a downtime is skipped, because people have just heard of it (F50, design part 2 §8.2). The screens
 * say it by this, and the clock goes by {@link toReminderAfterNewsSql}.
 *
 * @param startMs - the planned start, in milliseconds since 1970.
 * @param newsMs - when people were last told of the downtime.
 * @returns whether it is.
 */
export function isReminderAfterNews(startMs: number, newsMs: number): boolean {
  return newsMs > startMs - noNewsBeforeStartMs;
}

/**
 * SQL for {@link isReminderAfterNews}.
 *
 * @param startSql - the planned start.
 * @param newsSql - when people were last told.
 * @returns the condition.
 */
export function toReminderAfterNewsSql(startSql: string, newsSql: string): string {
  return `${newsSql} > ${startSql} - ${String(noNewsBeforeStartMs)}`;
}
