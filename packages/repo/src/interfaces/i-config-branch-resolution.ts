/**
 * What a config branch's `integrated/<B>` did with its generated change, by commit: the three
 * versions a human's conflict resolution started from, and its result (F37 acceptance 4).
 */
export interface IConfigBranchResolution {
  /** The parent's commit `integrated/<B>` forked from: the custom side the human saw. */
  readonly fork: string;
  /** The generated commit that fork carries: the older generated side. */
  readonly previousGenerated: string;
  /** The generated commit `integrated/<B>` carries now: the newer generated side. */
  readonly newGenerated: string;
  /** `integrated/<B>`'s tip: the result. */
  readonly resolved: string;
  /** The parent's tip, which the generated change is being carried onto now. */
  readonly parentTip: string;
}
