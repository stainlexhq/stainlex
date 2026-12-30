/** What a person says of a change that did not fit (F50, design part 1 §5.4). Either way it does not wait any more. */
export enum ConflictDecision {
  /** They have done by hand what was still to be done. */
  addedByHand = 'addedByHand',
  /** It is not needed. */
  discard = 'discard',
}
