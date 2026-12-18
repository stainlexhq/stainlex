/**
 * The `heartbeat:` of `monitors/config.yml` (F48, M17 appendix §B, design 2 §6.3): the user's own URLs a finished
 * run pings.
 */
export interface IMonitorHeartbeatConfig {
  /** Pinged after a finished run, written as exactly `{{env.NAME}}`. */
  url: string;
  /**
   * Pinged instead when the monitor itself is impaired (a failed delivery, a `Monitor/*` Error, an unwritable state
   * or history), written as exactly `{{env.NAME}}`; without it an impaired run pings nothing.
   */
  failUrl?: string;
}
