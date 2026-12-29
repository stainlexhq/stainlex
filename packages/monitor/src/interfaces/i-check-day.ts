import type { ICheckDayFigures } from './i-check-day-figures.js';
import type { ICountedRun } from './i-counted-run.js';

/**
 * One location's figures of one UTC day (F50, appendix 2 §G), kept at `history/days/<location>/<yyyy-mm-dd>.json`, or in
 * D1 as rows of `_stainlex_monitor_day`. A run counts on the day it started.
 */
export interface ICheckDay {
  /** The format's version; `1` is the only one. */
  schemaVersion: 1;
  /**
   * The newest runs counted, oldest first, at most `checkDayCountedRunsKept`: a run that writes again, or whose write
   * was answered by nobody, sees here whether and how far it is counted.
   */
  countedRuns: ICountedRun[];
  /**
   * Which summary's figures of this day were moved in here, by when that summary's days were last changed: they are not
   * added again. Absent when none were.
   */
  movedFromSummaryAt?: string;
  /** Each check's figures by its name, sorted by name. */
  checks: Record<string, ICheckDayFigures>;
}
