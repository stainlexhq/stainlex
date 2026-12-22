/**
 * The `type` of a signed webhook's body (F48, M17 appendix §D.3).
 */
export enum WebhookEventType {
  /** A check failed or was skipped in this run. */
  checkFailed = 'check.failed',
  /** A check passed after failing. */
  checkRecovered = 'check.recovered',
  /** A check missed scheduled runs. */
  checkMissedRuns = 'check.missedRuns',
  /** The run finished; sent under `notify: every-run` only. */
  runCompleted = 'run.completed',
}
