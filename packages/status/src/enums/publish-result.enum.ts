/** How a publishing pass ended that was not stopped by a failure (F50, design part 1 §5.1). */
export enum PublishResult {
  /** The page changed, and readers get the new one. */
  published = 'published',
  /** The page is as it was, and `live.json` says so. */
  unchanged = 'unchanged',
  /** Somebody else published meanwhile, so nothing was committed. The next pass puts every file right. */
  overtaken = 'overtaken',
}
