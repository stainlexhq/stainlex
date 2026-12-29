import type { IStatusFeed } from '@stainlex/monitor';

import { checkRules } from '../constants/check-rules.constant.js';

/**
 * Whether the last news is too old, or from a time that is still to come (F50, design part 2 §6.2).
 *
 * @param newsAtMs - when the news is from, by the monitor's clock.
 * @param intervalMs - how often there should be some; `null` when that is not known.
 * @param nowMs - now.
 * @returns whether it is. The clocks of two machines may differ by a few minutes; news from further ahead was written by a
 *   clock that is wrong, and would hide a silence.
 */
export function isOverdue(newsAtMs: number, intervalMs: number | null, nowMs: number): boolean {
  const { quietAfterMs, quietIntervals } = checkRules;
  const limitMs = Math.max(quietAfterMs, quietIntervals * (intervalMs ?? 0));
  return nowMs - newsAtMs > limitMs || newsAtMs - nowMs > quietAfterMs;
}

/**
 * Whether a feed is quiet: older than three intervals of its most frequent check, and than five minutes (F50, design part
 * 2 §6.2). It says nothing then, and never that something is down.
 *
 * @param feed - the last feed that was read.
 * @param nowMs - now.
 * @returns whether it is.
 */
export function isFeedQuiet({ writtenAt, checks }: IStatusFeed, nowMs: number): boolean {
  const intervals = Object.values(checks)
    .map(({ intervalMs }) => intervalMs)
    .filter((intervalMs) => intervalMs !== null);
  const shortestMs = intervals.length === 0 ? null : Math.min(...intervals);
  return isOverdue(Date.parse(writtenAt), shortestMs, nowMs);
}
