/** How the queue of emails is worked off (F50, design part 2 §10.2). */
export const deliveryRules = {
  /** How many deliveries are read at once: all of the queue that is ever in memory. */
  batchSize: 50,
  /** How many deliveries one write sets aside or ends: some milliseconds, after which the server does other things. */
  pieceSize: 1_000,
  /**
   * How long a claimed message is its sender's: five times what one send may take, so that clocks may differ by four minutes.
   * After a crash the message waits this long.
   */
  leaseMs: 5 * 60_000,
  /** A claim that ends later than this from now was written by a clock that is wrong, and does not count. */
  longestBelievedMs: 10 * 60_000,
  /**
   * A delivery that is due later than this from now was put off by a clock that is wrong, and is due. It is twice the longest wait
   * after a failure, an hour, so that the clocks of two servers may differ.
   */
  longestWaitMs: 2 * 60 * 60_000,
  /** How long one run claims messages. With a last send that is waited for it stays within the time of a part of the server. */
  runMs: 45_000,
  /** How long after a temporary failure a message is tried again. Task 1791 puts its own times in place of this one. */
  retryAfterMs: 5 * 60_000,
} as const;

/** Why somebody was not told, as `delivery` keeps it. */
export const droppedReasons = {
  /** The incident ended first, or the person confirmed, left or was put aside first. */
  outdated: 'It was no news any more, or not for this person any more.',
  /** Nothing readers may see is left of it. */
  noText: 'There was nothing to send any more.',
} as const;
