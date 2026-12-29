/**
 * How one check ended in a run (F48, appendix C.2), and the `lastStatus` its state entry keeps (appendix C.1).
 */
export enum MonitorCheckStatus {
  /** Every step passed, on the first attempt or after a retry. */
  passed = 'passed',
  /** A step failed on the last allowed attempt. */
  failed = 'failed',
  /** The check did not run, such as when an `{{env.NAME}}` it uses is unset. */
  skipped = 'skipped',
  /**
   * The run's deadline came before the check had an answer (F50, appendix 2 §G). Neither a failure nor a recovery: it
   * alerts nobody, leaves the check's state as it was and counts nowhere.
   */
  notRun = 'notRun',
}
