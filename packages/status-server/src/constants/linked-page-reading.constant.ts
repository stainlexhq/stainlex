/** The limits of reading the listed status pages (F50, hub design H3.4 and H4.1). */
export const linkedPageReading = {
  /** How many pages are read at the same time. */
  pagesAtOnce: 10,
  /** How long one page may take, with its redirects and all its files. */
  pageTimeoutMs: 8_000,
  /** How long all of them may take, since publishing waits for it. The rest counts as not read this minute. */
  turnTimeoutMs: 20_000,
  /**
   * The most bytes of one answer. The largest seen has 202 KB, and reading JSON blocks the server for as long as it takes: at
   * this size under a tenth of a second for the worst.
   */
  maxAnswerBytes: 512 * 1024,
  /** The longest a page may make us wait with `Retry-After`. */
  longestWaitMs: 10 * 60_000,
  /** A longer entity tag is not kept: it would be written and sent every minute. */
  maxEntityTagLength: 256,
  /** After how long without a state the team is told. */
  toldAfterMs: 30 * 60_000,
  /** How many pages one message, one finding or Home names. */
  namedAtMost: 10,
  /** How many addresses one look-up takes. They are read at the same time, so it lasts no longer than the slowest page may. */
  lookedUpAtMost: 30,
} as const;
