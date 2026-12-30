/** The environment variable with the API key of a command that talks to the admin (F50, design appendix §C). */
export const statusAdminKeyVariable = 'STAINLEX_STATUS_TOKEN';

/** How a command calls the admin (F50, design appendix §C). A person waits for it, often while something is down. */
export const statusAdminClientRules = {
  /** The most tries of one call. */
  maxAttempts: 3,
  /** How long to wait after a first try that failed; twice as long after the second. */
  retryDelayMs: 500,
  /** No try begins when the ones before took this long together, so nobody waits for more than about 20 seconds. */
  lastAttemptAfterMs: 15_000,
  /** The longest `Retry-After` that is waited for; a longer one is told to the person. */
  longestWaitSeconds: 5,
  /** How long one try may take. */
  callTimeoutMs: 10_000,
  /** How long drawing the whole page may take. */
  previewTimeoutMs: 30_000,
} as const;
