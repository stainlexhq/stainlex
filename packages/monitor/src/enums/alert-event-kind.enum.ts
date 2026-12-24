/**
 * What a delivered message reports (F48 M17, appendix §A.2 `IDeliveryResult.event`).
 *
 * @remarks
 * Defined with the run history (task 1210), which records each delivery; the alert-channel port (task 1204) adopts it.
 * The name is not on the M17 names page: to confirm.
 */
export enum AlertEventKind {
  /** The run's summary message, such as the Slack card. */
  run = 'run',
  /** A check changed to failing. */
  failed = 'failed',
  /** A check passed after failing. */
  recovered = 'recovered',
  /** A check missed scheduled runs. */
  missedRuns = 'missedRuns',
  /** A PagerDuty incident opened. */
  trigger = 'trigger',
  /** A PagerDuty incident closed. */
  resolve = 'resolve',
}
