/** What a file in `emergency/` may be at most (F50, appendix §F). Whoever holds the store's key can put anything there. */
export const emergencyLimits = {
  /**
   * A larger file is not read. The largest one stainlex writes has 25,000 characters of text at 6 bytes each, as JSON writes a
   * control character, and a status for each of 1,100 components: less than 220 KB.
   */
  maximumBytes: 262_144,
  /** A file dated further ahead of the reader's clock does not count: every later one would have to be later still. */
  maximumAheadMs: 86_400_000,
} as const;
