/** How a publishing pass ended that was not stopped by a failure (F50, design part 1 §5.1). */
export enum PublishResult {
  /** The page changed, and readers get the new one. */
  published = 'published',
  /** The page is as it was, and `live.json` says so. */
  unchanged = 'unchanged',
  /**
   * Somebody else published during every round, so nothing was committed. Files of this pass may stand among the committed
   * ones; the next pass that runs a minute later, whoever runs it, finds them by their entity tags and puts them right.
   */
  overtaken = 'overtaken',
  /** What was read must not be public yet, so nothing was written. Readers keep the last page. */
  held = 'held',
}
