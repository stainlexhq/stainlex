import type { ISiteImportedDay } from './i-site-imported-day.js';
import type { ISiteStatusSpan } from './i-site-status-span.js';
import type { ISiteUptimeRun } from './i-site-uptime-run.js';

/** What the page says about a component's last 90 days (F50, design part 2 §8.4). */
export interface ISiteUptime {
  /** The uptime in per cent, from 0 to 100, not rounded; `null` when there is no information at all. */
  uptimePercent: number | null;
  /** The days with trouble or without information, oldest first. A day in no run had no trouble. */
  runs: ISiteUptimeRun[];
  /** What it showed when, oldest first, so that the CLI can work the figures out again. */
  spans: ISiteStatusSpan[];
  /** Imported whole days, oldest first; such a day wins over its spans. */
  importedDays: ISiteImportedDay[];
}
