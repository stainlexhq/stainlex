import type { IRunHistoryCheckSummary } from './i-run-history-check-summary.js';

/**
 * One location's rolling summary (F48 M17, appendix §A.4, design §4.4, G-3 (a)): rewritten each run at
 * `history/summary/<location>.json`, the one object the dashboard reads per location.
 *
 * @remarks
 * Each location is the only writer of its summary (design §4.5); a store with revisions refuses a write over a
 * changed one (`Monitor/HistoryConflict`).
 */
export interface IRunHistorySummary {
  /** The format's version; `1` is the only one. */
  schemaVersion: 1;
  /** The location it summarises. */
  location: string;
  /** When the newest folded run finished, ISO 8601 UTC. */
  updatedAt: string;
  /** `history.keepDays` of the newest run: how many days the dashboard shows. Absent in a summary written before F50. */
  keepDays?: number;
  /**
   * When the days the checks still hold were last changed, once a summary that left them as they were has been written
   * over it; else that is `updatedAt`. A daily file they were moved into names it (`movedFromSummaryAt`).
   */
  daysUpdatedAt?: string;
  /** One entry per check that has a result, sorted by name. */
  checks: IRunHistoryCheckSummary[];
}
