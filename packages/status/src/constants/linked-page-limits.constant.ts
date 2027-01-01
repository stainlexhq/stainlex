/** What the list of other status pages may hold, and how long it waits (F50, hub design H4.1). */
export const linkedPageLimits = {
  /** Lines on a page: all are read within one tick, and they weigh about 40 KB of the front page's 500. */
  maximumLines: 100,
  /** Without a good read for this long a page is unknown: a lost minute is no news. */
  unknownAfterMs: 5 * 60_000,
  /** A stainlex page whose `live.json` is older than this may have a dead admin, so its green files prove nothing (H4.3). */
  liveFileOldAfterMs: 10 * 60_000,
  /**
   * How far ahead of ours the clock of a page may be and still count: clocks of two machines differ a little. A time further
   * ahead proves nothing, since it would stay "fresh" for as long as the difference lasts.
   */
  clockAheadToleranceMs: 60_000,
  /** The most entries of one list in the answer of another page: several times what the largest pages have. */
  maximumForeignEntries: 2_000,
} as const;
