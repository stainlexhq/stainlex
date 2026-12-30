/**
 * What writing the state gave (F48, M16 appendix §A.1): written, refused as a conflict, or failed.
 *
 * @remarks
 * `MonitorRunService` turns `isConflict` into `Monitor/StateConflict` (Warning) and any other problem into
 * `Monitor/StateUnwritable` (Error); either way the run's report and Slack stand.
 */
export interface IMonitorStateWriteOutcome {
  /** Whether the state is now the one given. */
  isWritten: boolean;
  /** Why it was not written, naming the cause and never the content; `null` once written. */
  problem: string | null;
  /** Whether the stored state changed since the run read it, so this run's state was not written over it. */
  isConflict: boolean;
  /**
   * `true` when the store refused the write because this object is written too often, as Cloud Storage and R2 do beyond
   * one write a second, so the same write can work a moment later; absent otherwise.
   */
  isThrottled?: true;
  /**
   * The revision the write gave what is stored, which the run's next write goes over; absent when nothing was written
   * and for a store without revisions.
   */
  revision?: string | null;
}
