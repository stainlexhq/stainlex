/** The times of the tick (F50, design part 1 §1 and part 3 §16.1). */
export const tickTimes = {
  /** How long from the start of one tick to the start of the next. */
  intervalMs: 60_000,
  /** How often the server looks for a change to publish: one small read, so that a change is public within a second. */
  changePollMs: 100,
  /** How often the server looks for something to tell subscribers, of whom a new one waits for it: a few small reads. */
  mailPollMs: 1_000,
  /**
   * How long a part may give no sign that it goes on. It is under {@link healthyForMs}, so a part that hangs fails like any
   * other, and does not make the whole server look dead.
   */
  partTimeoutMs: 120_000,
  /**
   * How long a tick waits for a part that goes on. The part then gets to its end alone, and the server does not look dead
   * meanwhile. It is over {@link partTimeoutMs}, so that a part that hangs has failed by then.
   */
  longPartMs: 130_000,
  /** How often a part that is at work renews its lease: well within `leaseTimes.durationMs`. */
  leaseRenewalMs: 30_000,
  /** How long after a tick the server counts as healthy: three ticks. */
  healthyForMs: 180_000,
} as const;
