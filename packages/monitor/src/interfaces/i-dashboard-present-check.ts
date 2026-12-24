import type { IRunHistoryCheckSummary } from './i-run-history-check-summary.js';

/** A check's summary at a location that has a result for it (F48 M17, the dashboard model's merge). */
export interface IDashboardPresentCheck {
  /** The location. */
  location: string;
  /** When that location's summary was last written; the newest one's facts are shown (ruling R35). */
  updatedAt: string;
  /** The check's summary there. */
  check: IRunHistoryCheckSummary;
}
