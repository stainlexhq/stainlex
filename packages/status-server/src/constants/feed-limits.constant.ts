/** The limits of reading the monitor's feeds (F50, design part 2 §6.2). */
export const feedLimits = {
  /** How long one call to a store may take. */
  callTimeoutMs: 15_000,
  /** The largest feed that is read. One of 1,000 checks with 500 outages has about 300 KB. */
  maxFeedBytes: 1024 * 1024,
  /** The most locations of a store: the monitor's quorum counts to 20. */
  maxLocations: 50,
} as const;
