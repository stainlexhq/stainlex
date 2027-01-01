const minuteMs = 60_000;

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
  leaseMs: 5 * minuteMs,
  /** A claim that ends later than this from now was written by a clock that is wrong, and does not count. */
  longestBelievedMs: 10 * minuteMs,
  /**
   * A delivery that is due later than this from now was put off by a clock that is wrong, and is due. It is twice the longest wait
   * after a failure, an hour, so that the clocks of two servers may differ.
   */
  longestDelayMs: 2 * 60 * minuteMs,
  /** How long one run claims messages. With a last send that is waited for it stays within the time of a part of the server. */
  runMs: 45_000,
  /** How long after a temporary failure a message is tried again, by how often it was tried before; then as after the last. */
  retryAfterMs: [minuteMs, 5 * minuteMs, 15 * minuteMs, 60 * minuteMs],
  /** How long the whole queue waits after a failure that is about every message, first and each time it fails again; then as the last. */
  pauseMs: [minuteMs, 2 * minuteMs, 5 * minuteMs, 10 * minuteMs],
  /** A message whose cause is this old is not worth sending any more. */
  longestWaitMs: 4 * 60 * minuteMs,
} as const;

/** What `delivery` keeps of a message that expired, by the cause. The team is told of each cause by itself. */
export const expiredReasons = {
  /** The provider took nothing, or not this one. What it said last comes behind. */
  notTaken: 'It could not be sent within four hours.',
  /** Nothing may go out, since `SendSwitchService` is off. */
  untested:
    'It could not be sent within four hours, because no test email of the sender had passed.',
} as const;

/** Why somebody was not told, as `delivery` keeps it. */
export const droppedReasons = {
  /** The incident ended first, or the person confirmed, left or was put aside first. */
  outdated: 'It was no news any more, or not for this person any more.',
  /** Nothing readers may see is left of it. */
  noText: 'There was nothing to send any more.',
} as const;
