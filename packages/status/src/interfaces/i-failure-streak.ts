/** Failures of a check in a row (F50, design part 2 §6.4): an outage of the feed, with its times as numbers. */
export interface IFailureStreak {
  /** The first failure, in milliseconds since 1970. */
  startedAtMs: number;
  /** The pass that ended it; `null` while it lasts. */
  endedAtMs: number | null;
  /** How many failures it has. */
  failedRuns: number;
}
