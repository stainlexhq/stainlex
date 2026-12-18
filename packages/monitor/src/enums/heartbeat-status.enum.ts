/**
 * What happened to a run's heartbeat ping (F48 M17, appendix §A.2).
 */
export enum HeartbeatStatus {
  /** The heartbeat URL accepted the ping. */
  pinged = 'pinged',
  /** The ping was attempted and not accepted. */
  failed = 'failed',
  /** No heartbeat is configured. */
  notConfigured = 'notConfigured',
}
