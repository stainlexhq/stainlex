/** How long a caller that somebody waits for lets an S3 store take. */
export interface IS3CallLimits {
  /** How long one try may take, in milliseconds. */
  requestTimeoutMs: number;
  /** How many tries a call has. */
  maxAttempts: number;
}
