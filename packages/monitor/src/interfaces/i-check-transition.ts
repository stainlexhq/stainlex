/**
 * What changed for one check between two runs: a first failure, a recovery, missed runs, or missed runs with either
 * (F48, design §8.2, appendix 2 §J.3; F50, appendix 2 §G). One per check that changed state or missed runs; it feeds
 * the alert channels (appendix B.3 and B.4) and the report.
 */
export interface ICheckTransition {
  /** The check's name. */
  checkName: string;
  /** Whether it passed now after failing in the previous run (appendix B.3). */
  isRecovered: boolean;
  /**
   * Whether it failed or was skipped now and did not in the previous run, or has no previous run: the start of an
   * outage. `false` on every later failing run, so an outage has exactly one.
   */
  isNewlyFailing: boolean;
  /** Runs failed in a row before this one (the `k` of B.3); `0` when not recovered. */
  failedRuns: number;
  /**
   * The start of the first failed run of this outage: this run's start when newly failing, the instant the state kept
   * when recovered (B.3's time). `null` when neither. The state's `failingSince` is the same instant. Under a quorum a
   * channel is told the start of the run that opened the change instead (`QuorumAlertScopeService`).
   */
  failingSince: Date | null;
  /** Runs missed since the previous one (the `c` of B.4); `0` when none. */
  missedRuns: number;
  /** When the check last ran before this run (B.4's time); `null` when it has no state entry. */
  lastRunAt: Date | null;
  /** The run's time minus `lastRunAt`, in milliseconds; `null` when it has no state entry. */
  gapMs: number | null;
  /** The larger of the check's and the runner's interval (the `d` of B.4); `null` when the check has no schedule. */
  intervalMs: number | null;
}
