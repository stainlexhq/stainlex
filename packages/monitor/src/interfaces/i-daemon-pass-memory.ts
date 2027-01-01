/**
 * What one pass of `monitor daemon` hands to the next (F48, design §8.3); everything else is read afresh, so the
 * daemon's memory stays flat: each map holds at most one entry per check.
 */
export interface IDaemonPassMemory {
  /**
   * When each check's last completed run ended, by check name: its schedule's fires up to then fell while it was
   * running, so its next run waits for the first fire after it.
   */
  coveredUntilByName: ReadonlyMap<string, Date>;
  /**
   * The fire each check's last completed run was for, by check name. The next fires count from it, not from when that
   * run started, so a run that starts late does not push the ones after it back.
   */
  lastFireByName: ReadonlyMap<string, Date>;
  /** When the last failed pass ended, or `null` when none failed: no check runs for a fire at or before it. */
  failedAt: Date | null;
  /** Each check's fires skipped while its run was going, by check name, until its next run reports them. */
  overlapSkippedByName: ReadonlyMap<string, number>;
}
