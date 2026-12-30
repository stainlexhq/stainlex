/** How the mails go out that ask a new subscriber to confirm (F50, design part 2 §10.1). */
export const confirmMailRules = {
  /** How many go in one run, well within the time of a part. */
  batchSize: 50,
  /** How long after a temporary failure one is tried again. The person waits, but a mailbox that greylists needs this long. */
  retryAfterMs: 5 * 60_000,
} as const;
