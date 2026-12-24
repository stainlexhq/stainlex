/**
 * One UTC day of a check in its location's summary (F48 M17, appendix §A.4 `days`).
 */
export interface IRunHistoryDay {
  /** The UTC day, `yyyy-mm-dd`. */
  date: string;
  /** Results recorded that day, skipped ones included. */
  runs: number;
  /** Results that failed. */
  failures: number;
  /** Runs missed, summed over the day's results. */
  missedRuns: number;
  /**
   * How many passed or failed results fell in each latency bucket: 16 counts, the first 15 at or under the bound of
   * the same index in `historyLatencyBucketBoundsMs`, the last over its last bound. A skipped result is not counted.
   */
  latencyBuckets: number[];
}
