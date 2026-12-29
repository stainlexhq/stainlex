import type { IStatusFeed } from '@stainlex/monitor';

import { checkRules } from '../constants/check-rules.constant.js';
import type { INews } from '../interfaces/i-news.js';

/**
 * Whether the last news is too old, or from a time that is still to come (F50, design part 2 §6.2).
 *
 * @param news - when the news is from and by when there should be more, both by the monitor's clock.
 * @param nowMs - now.
 * @returns whether it is. The clocks of two machines may differ by a few minutes; news from further ahead was written by a
 *   clock that is wrong, and would hide a silence.
 */
export function isOverdue({ atMs, intervalMs, nextRunBy }: INews, nowMs: number): boolean {
  const { quietAfterMs, quietIntervals } = checkRules;
  const isFromTheFuture = atMs - nowMs > quietAfterMs;
  const limitMs =
    nextRunBy === undefined
      ? atMs + Math.max(quietAfterMs, quietIntervals * (intervalMs ?? 0))
      : Date.parse(nextRunBy);
  return isFromTheFuture || nowMs > limitMs;
}

/**
 * Whether a feed is quiet: its next run is overdue by the monitor's own word (F50, design part 2 §6.2). One that does not
 * say is quiet when it is older than three intervals of its most frequent check, and than five minutes. It says nothing
 * then, and never that something is down.
 *
 * @param feed - the last feed that was read.
 * @param nowMs - now.
 * @returns whether it is.
 */
export function isFeedQuiet({ writtenAt, checks, nextRunBy }: IStatusFeed, nowMs: number): boolean {
  const intervals = Object.values(checks)
    .map(({ intervalMs }) => intervalMs)
    .filter((intervalMs) => intervalMs !== null);
  const intervalMs = intervals.length === 0 ? null : Math.min(...intervals);
  return isOverdue({ atMs: Date.parse(writtenAt), intervalMs, nextRunBy }, nowMs);
}
