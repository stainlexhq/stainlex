/** What holds for every call of the API (F50, design part 3 §12 and appendix §D). */
export const apiRules = {
  /**
   * The most entries of one answer, and how many there are when the call does not say, as
   * [Statuspage's](https://developer.statuspage.io/) (retrieved 2026-12-29).
   */
  maxListEntries: 100,
  /**
   * What an `Idempotency-Key` may be. Statuspage has no such header; it becomes `change.id`, so it stays short, and
   * readable in the log.
   */
  idempotencyKeyPattern: /^[\x20-\x7e]{1,255}$/,
  /** How exact `apiToken.lastUsedAt` is, so that a busy key does not write it with every call. */
  lastUseExactnessMs: 60 * 60 * 1000,
} as const;
