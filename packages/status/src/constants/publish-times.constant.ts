/** The times and limits of a publishing pass (F50, design part 1 §5.1). */
export const publishTimes = {
  /**
   * How long a pass of another writer that has not ended is left alone. It takes a few seconds, so one that began longer ago
   * was stopped, or hangs. The next pass then puts right what it left behind.
   */
  passPatienceMs: 60_000,
  /**
   * How long a pass that has not ended is remembered. A write it had sent off can still land until then, and nobody is
   * blamed for it.
   */
  openPassMs: 3_600_000,
  /**
   * How long a style, a script or an image stays after the page stopped using it: copies of the page in a CDN and in open tabs
   * still need it. A file nobody lists is deleted as late.
   */
  droppedFileMs: 86_400_000,
  /**
   * How long a CDN may give an older copy of a file, with a second to spare (`resolvePublishHeaders`). After that, a `publish.json`
   * read at the public address names a `site/<hash>.json` that is there.
   */
  cachedCopyMs: 31_000,
  /** How often a pass starts again before it leaves the page to the next minute. */
  maximumRounds: 5,
} as const;
