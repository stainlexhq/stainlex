/** How long a caller that somebody waits for lets an S3 store take. */
export interface IS3CallLimits {
  /** How long the store may take to answer one try, in milliseconds. A write has longer, by the size of its body. */
  requestTimeoutMs: number;
  /** How many tries a call has. */
  maxAttempts: number;
}
