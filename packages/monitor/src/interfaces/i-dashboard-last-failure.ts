import type { IRunHistoryLastFailure } from './i-run-history-last-failure.js';

/**
 * A check's newest failure across every location (F48 M17, design §4.7): the summary's `lastFailure` and where it
 * happened.
 */
export interface IDashboardLastFailure extends IRunHistoryLastFailure {
  /** The location the failing run ran in. */
  location: string;
}
