/**
 * What one check did on one UTC day at one location (F50, appendix 2 §G). The four counts are apart, and a check the
 * run's deadline kept from running is in none of them.
 */
export interface ICheckDayFigures {
  /** Runs that passed, on any attempt. */
  passed: number;
  /** Runs that failed. */
  failed: number;
  /** Runs that were skipped, such as for an unset variable. */
  skipped: number;
  /** Runs that never happened, summed over the day's results. */
  missed: number;
  /**
   * How many passed or failed runs fell in each latency bucket: 16 counts, the first 15 at or under the bound of the
   * same index in `historyLatencyBucketBoundsMs`, the last over its last bound.
   */
  latencyBuckets: number[];
}
