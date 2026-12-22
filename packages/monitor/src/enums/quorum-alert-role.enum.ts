/**
 * What this location does about one check's alerts under a quorum (F48 M17, design 2 §7.5).
 */
export enum QuorumAlertRole {
  /** Alerts on its own, as with `minFailingLocations: 1`: no quorum applies, or it could not be read or claimed. */
  alone = 'alone',
  /**
   * Created the newest claim, which its own result still shows: alerts as alone, so its channels keep their own retries
   * and repeats (a PagerDuty event retried next run, Slack's message on each failing run), and nobody else does.
   */
  owned = 'owned',
  /** Sends nothing about a change: the quorum's view did not change, or is unknown. */
  held = 'held',
  /** Created the `open` claim: sends the change to failing. */
  opened = 'opened',
  /** Created the `resolve` claim: sends the recovery. */
  resolved = 'resolved',
  /** Another location's claim sent the change: recorded as `deduplicated`, sent by nobody here. */
  deduplicated = 'deduplicated',
}
