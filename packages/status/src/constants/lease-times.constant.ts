/** The times of the leases (F50, design part 1 §1). */
export const leaseTimes = {
  /**
   * How long a lease lasts from when it was taken or renewed: two ticks. A job renews well within it; after a holder that
   * died, the job stands still for no longer than this.
   */
  durationMs: 120_000,
  /**
   * An end further away than this was written by a clock that is wrong, and does not count. It is twice the duration, so
   * a holder whose clock is ahead by less than one duration keeps its lease.
   */
  longestBelievedMs: 240_000,
} as const;
