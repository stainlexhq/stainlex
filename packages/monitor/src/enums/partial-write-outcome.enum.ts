/**
 * What one write of a run that is still going came to (F50, appendix 2 §G).
 */
export enum PartialWriteOutcome {
  /** The finished checks are stored. */
  stored = 'stored',
  /** They are not all stored; the next write tries again. */
  failed = 'failed',
  /** Another run wrote the state or the summary, or the store does not answer: the run writes only at its end. */
  stopped = 'stopped',
}
