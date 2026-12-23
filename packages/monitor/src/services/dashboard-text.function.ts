import { historyRecentKept } from '../constants/run-history.constant.js';
import type { IDashboardCheckLocation } from '../interfaces/i-dashboard-check-location.js';

/** Every run of three digits before the end of the whole part of a number, for its thousands separators. */
const thousands = /\B(?=(\d{3})+(?!\d))/g;

/** What stands for a figure with no value, such as an uptime over a window with no run. */
const noFigure = '–';

/**
 * A whole number with comma thousands separators, the same on every machine (no locale is read).
 *
 * @param value - the number.
 * @returns such as `8,192`.
 */
export function toGroupedNumber(value: number): string {
  return String(Math.round(value)).replace(thousands, ',');
}

/**
 * An ISO 8601 UTC time as the dashboard writes it.
 *
 * @param isoTime - such as `2026-12-18T09:20:00.000Z`.
 * @returns such as `2026-12-18 09:20 UTC`.
 */
export function toDashboardTime(isoTime: string): string {
  return `${isoTime.slice(0, 10)} ${isoTime.slice(11, 16)} UTC`;
}

/**
 * An uptime as a percentage with two decimals, rounded down so 100.00% means every run passed.
 *
 * @param uptime - the fraction from 0 to 1, or `null` with no run.
 * @returns such as `99.84%`, or an en dash.
 */
export function toUptimeText(uptime: number | null): string {
  if (uptime === null) {
    return noFigure;
  }
  return `${(Math.floor(uptime * 10_000) / 100).toFixed(2)}%`;
}

/**
 * A latency percentile as the bucket bound reached, an upper bound (appendix §A.4).
 *
 * @param latencyMs - the bound in milliseconds, `Infinity` over the last bound, or `null` when none is counted.
 * @param lastBoundMs - the last bucket bound, which an `Infinity` is over.
 * @returns such as `≤ 8,192 ms` or `> 262,144 ms`, or an en dash.
 */
export function toLatencyText(latencyMs: number | null, lastBoundMs: number): string {
  if (latencyMs === null) {
    return noFigure;
  }
  if (latencyMs === Number.POSITIVE_INFINITY) {
    return `> ${toGroupedNumber(lastBoundMs)} ms`;
  }
  return `≤ ${toGroupedNumber(latencyMs)} ms`;
}

/**
 * Names joined as a sentence lists them.
 *
 * @param names - the names, in order.
 * @returns `a`, `a and b`, or `a, b and c`.
 */
export function joinNames(names: readonly string[]): string {
  if (names.length < 2) {
    return names.join('');
  }
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}`;
}

/**
 * A count with its noun, singular for one.
 *
 * @param count - how many.
 * @param noun - the singular noun.
 * @returns such as `1 check` or `3 checks`.
 */
export function countNoun(count: number, noun: string): string {
  return `${toGroupedNumber(count)} ${noun}${count === 1 ? '' : 's'}`;
}

/**
 * How long a check has failed in some locations, never claiming a start the kept results do not show: "since <time>"
 * when every streak began inside them, "for at least the last 50 runs" when a streak fills them.
 *
 * @param failing - the locations whose newest run failed, each with its streak.
 * @returns such as `since 2026-12-18 09:05 UTC`, `for at least the last 50 runs`, or `for at least the last 50 runs
 *   in eu-west` when only some streaks fill the kept results.
 */
export function describeFailingSpan(failing: readonly IDashboardCheckLocation[]): string {
  const openEnded = failing.filter(({ isStreakOpenEnded }) => isStreakOpenEnded);
  const atLeast = `for at least the last ${countNoun(historyRecentKept, 'run')}`;
  if (openEnded.length === failing.length) {
    return atLeast;
  }
  if (openEnded.length > 0) {
    return `${atLeast} in ${joinNames(openEnded.map(({ location }) => location))}`;
  }
  const since = failing.map(({ streakSince }) => streakSince ?? '').sort()[0] ?? '';
  return `since ${toDashboardTime(since)}`;
}

/**
 * How many of the newest runs a check was skipped in, in every given location: the shortest streak, so the count holds
 * for each, and "at least" when every streak fills the kept results.
 *
 * @param skipped - the locations whose newest run was skipped, each with its streak.
 * @returns such as `in its last run`, `in the last 3 runs` or `for at least the last 50 runs`.
 */
export function describeSkippedSpan(skipped: readonly IDashboardCheckLocation[]): string {
  if (skipped.every(({ isStreakOpenEnded }) => isStreakOpenEnded)) {
    return `for at least the last ${countNoun(historyRecentKept, 'run')}`;
  }
  const shortest = Math.min(...skipped.map(({ streak }) => streak));
  return shortest === 1 ? 'in its last run' : `in the last ${countNoun(shortest, 'run')}`;
}
