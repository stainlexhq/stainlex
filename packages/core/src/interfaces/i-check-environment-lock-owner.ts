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
   * When the holding process started, in milliseconds since the epoch, taken from its own clock and uptime
   * (`readOwnProcessStart`): a live PID whose start time differs by more than the tolerance is another process that
   * reused the PID.
   */
  processStart: number | null;
  /**
   * On Linux, the holding process's exact identity, `<boot id>:<start ticks>` from `/proc/self/stat`, compared with
   * no tick-rate conversion; `null` elsewhere, where `processStart` is used.
   */
  processTicks: string | null;
}
