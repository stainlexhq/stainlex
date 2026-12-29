/** The limits of `status doctor` (F50, design part 3 §16.1). */
export const doctorLimits = {
  /** How long one check may take. All run at once, and the API must answer within `requestLimits.answerTimeoutMs`. */
  checkTimeoutMs: 18_000,
  /** How long one address may take to answer. The longest check opens three, one after the other. */
  requestTimeoutMs: 5_000,
  /** The longest a page may be kept, in seconds: what it is stored with (F50, design part 1 §5.2). */
  longestPageAgeSeconds: 30,
  /** After how long an old copy at the public address is no longer a matter of `Cache-Control`. */
  oldCopyAfterMs: 2 * 60_000,
  /** How long after the last tick a server counts as running: what `/healthz` goes by, three ticks. */
  serverAliveForMs: 3 * 60_000,
  /** How far the clock may be from that of the page's server. */
  clockToleranceMs: 60_000,
  /** With less than this free, the database and the copy that a backup makes of it may soon not fit. */
  smallestFreeBytes: 512 * 1024 * 1024,
} as const;
