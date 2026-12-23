/**
 * Who holds a check environment's lock, as the lock file records it (M18 task 1350, fix round 1).
 */
export interface ICheckEnvironmentLockOwner {
  /** The holding process's ID. */
  pid: number;
  /** The holding machine's host name: a PID is only checked on the machine that wrote it. */
  host: string;
  /** A token unique to this hold, so a release or a takeover never touches another holder's lock. */
  token: string;
  /**
   * When the holding process started, as the platform reports it (`readProcessStartTime`), or `null` where that
   * cannot be read: a live PID whose start time differs is another process that reused the PID.
   */
  processStart: string | null;
}
