import type { ICheckDayRead } from './i-check-day-read.js';
import type { IRunHistoryCheck } from './i-run-history-check.js';

/**
 * What a run has counted in the daily file of the day it started (F50, appendix 2 §G). The writes change it.
 */
export interface IRunDayProgress {
  /** The checks each of the run's writes counted, the first write first. */
  checksByWrite: Array<readonly IRunHistoryCheck[]>;
  /** The day as the run's last write left it; `null` before the first, and when that write was not confirmed. */
  stored: ICheckDayRead | null;
}
