import type { ICheckTransition } from './i-check-transition.js';
import type { IRunReportInput } from './i-run-report-input.js';
import type { IScheduleInterval } from './i-schedule-interval.js';

/**
 * A run beside the state the previous one left (F48, design §5 step 6).
 */
export interface IRunComparison {
  /** The run's input with each result's `recovered` and `missedRuns` set. */
  input: IRunReportInput;
  /** What changed for each check, sorted by name. */
  transitions: ICheckTransition[];
  /** The schedule interval of each check that has one. */
  intervals: IScheduleInterval[];
}
