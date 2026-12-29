/**
 * What the checks say about a component (F50, design part 2 §6.4, appendix 2 §I): the values of the `state` column of
 * `signal`.
 */
export enum SignalState {
  /** Nobody can say: the monitor is silent, or no check can run. It never means that something is down. */
  unknown = 'unknown',
  /** Every check that can run passes. */
  passing = 'passing',
  /** A check failed, and that is not confirmed yet. */
  suspect = 'suspect',
  /** A failure is confirmed. */
  failing = 'failing',
  /** Every check passes again, but not for long enough yet. */
  clearing = 'clearing',
}
