/**
 * What happened to one alert message of a run (F48 M17, appendix §A.2): `MonitorNotificationStatus` plus
 * `deduplicated`.
 *
 * @remarks
 * Defined with the run history (task 1210), which records each delivery; the alert-channel port (task 1204) adopts it.
 */
export enum DeliveryStatus {
  /** The channel accepted it. */
  sent = 'sent',
  /** It was attempted and not accepted after the channel's retries. */
  failed = 'failed',
  /** It was not attempted, such as under `--no-notify` or with nothing to report. */
  notSent = 'notSent',
  /** Another location sent it, by the quorum's claim (design 2 §7.5). */
  deduplicated = 'deduplicated',
}
