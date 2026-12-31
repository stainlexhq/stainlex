import type { IMonitorHttpExchange } from '@stainlex/monitor';

/** The longest that a service may make an import wait before it asks again. */
export const longestSourceWaitMs = 600_000;

/** @returns how long a header with a number of seconds, or with a date, says to wait; `null` when it says neither. */
function readWaitMs(text: string | undefined, nowMs: number): number | null {
  if (text === undefined) return null;
  const waitMs = /^\d+$/.test(text) ? Number(text) * 1_000 : Date.parse(text) - nowMs;
  return Number.isNaN(waitMs) ? null : Math.max(0, Math.min(waitMs, longestSourceWaitMs));
}

/**
 * Finds out how long to wait after an answer that said that there were too many requests (F50, task 1908).
 *
 * @param headers - its headers: `Retry-After`, or else `RateLimit-Reset`, which Instatus has in every answer (raw 20 §2).
 * @param nowMs - now.
 * @param usualMs - how long when they do not say it.
 * @returns the time, never more than {@link longestSourceWaitMs}.
 */
export function resolveBusyWaitMs(
  headers: IMonitorHttpExchange['headers'],
  nowMs: number,
  usualMs: number,
): number {
  return (
    readWaitMs(headers['retry-after'], nowMs) ??
    readWaitMs(headers['ratelimit-reset'], nowMs) ??
    usualMs
  );
}

/**
 * Finds out whether a service would refuse the next request, since something else has used its limit up.
 *
 * @param headers - the headers of a good answer.
 * @param nowMs - now.
 * @returns how long until it takes one again; 0 when it does now, or says nothing.
 */
export function resolveSpentWaitMs(
  headers: IMonitorHttpExchange['headers'],
  nowMs: number,
): number {
  if (headers['ratelimit-remaining'] !== '0') return 0;
  return readWaitMs(headers['ratelimit-reset'], nowMs) ?? 0;
}
