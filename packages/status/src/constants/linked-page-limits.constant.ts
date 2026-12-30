/** What the list of other status pages may hold (F50, hub design H4.1). */
export const linkedPageLimits = {
  /** Lines on a page: all are read within one tick, and they weigh about 40 KB of the front page's 500. */
  maximumLines: 100,
} as const;
