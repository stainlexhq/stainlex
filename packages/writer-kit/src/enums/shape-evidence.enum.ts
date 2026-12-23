/**
 * What the Stainless evidence says about a shape a target refuses: the evidence status of its
 * refusal registry row (design v1 §6.2, task 1312), which the support matrix shows (task 1370).
 *
 * @remarks
 * Recorded from what the code and the wiki already say about each refusal, never guessed: a row
 * whose reason no evidence survey is recorded for is `unsurveyed`, not `unseen`.
 */
export enum ShapeEvidence {
  /** A pinned Stainless SDK shows the shape; the writer has yet to write it. */
  seen = 'seen',
  /** An evidence survey found no pinned Stainless SDK that shows it (UNCONFIRMED). */
  unseen = 'unseen',
  /** No evidence survey is recorded for it. */
  unsurveyed = 'unsurveyed',
  /**
   * Not a shape a Stainless SDK would show: the config leaves out or contradicts what the target
   * needs, such as a package name that is not set.
   */
  notApplicable = 'notApplicable',
}
