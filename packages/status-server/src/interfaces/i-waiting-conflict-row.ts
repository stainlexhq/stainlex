/** A change made without the admin that waits for a decision, as `status doctor` reads it from `emergencyEntry` (F50, appendix §A). */
export interface IWaitingConflictRow {
  /** Why it did not fit, as the end of a sentence; `null` when nothing was noted. */
  readonly reason: string | null;
  /** When its file was first seen, in milliseconds since 1970. */
  readonly seenAt: number;
}
