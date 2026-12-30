import type { IUptimeSpan } from './i-uptime-span.js';
import type { IUptimeStoredDay } from './i-uptime-stored-day.js';

/**
 * Everything one component's uptime is worked out from (F50, design part 2 §8.4).
 */
export interface IUptimeHistory {
  /** The first day that counts, as `YYYY-MM-DD` in the page's zone; `null` when the team set none. */
  readonly startDate: string | null;
  /** The statuses it showed, in any order. No two overlap, since a component shows one status at a time. */
  readonly spans: readonly IUptimeSpan[];
  /** The stored days, at most one a date; each wins over the spans of its day. */
  readonly storedDays: readonly IUptimeStoredDay[];
}
