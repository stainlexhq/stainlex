/**
 * What every send of one run's alert fan-out shares (F48, M17 design §5.4): the destinations already sent to, for the
 * spacing, and the run's signal.
 */
export interface IAlertSendContext {
  /** `<kind> <destination>` of every destination sent to so far in the run. */
  sentTo: Set<string>;
  /** Stops the waits and the sends. */
  signal: AbortSignal;
}
