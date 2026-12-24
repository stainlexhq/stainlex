import type { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import type { IDashboardUptime } from './i-dashboard-uptime.js';
import type { IRunHistoryCheckSummary } from './i-run-history-check-summary.js';

/**
 * One check at one location, as the dashboard shows it (F48 M17, design §4.7 and design 2 §7.5: a column per
 * location).
 */
export interface IDashboardCheckLocation {
  /** The location. */
  location: string;
  /** The check's summary at that location; `null` when the location has no result for it. */
  summary: IRunHistoryCheckSummary | null;
  /** How the newest run there ended; `null` with no result. */
  status: MonitorCheckStatus | null;
  /** How many of the newest results in a row ended as `status`; `0` with no result. */
  streak: number;
  /** When the oldest kept run of that streak started, ISO 8601 UTC; `null` with no result. */
  streakSince: string | null;
  /**
   * Whether the streak fills every kept result (`historyRecentKept`), so it may have begun before `streakSince`: the
   * pages then say "for at least the last 50 runs", never "since".
   */
  isStreakOpenEnded: boolean;
  /** The uptime there. */
  uptime: IDashboardUptime;
  /**
   * The p50 over the newest UTC day, the latency bucket bound reached; `Infinity` over the last bound; `null` when
   * none is counted.
   */
  p50Ms: number | null;
  /** The p95 over the newest UTC day, as `p50Ms`. */
  p95Ms: number | null;
}
