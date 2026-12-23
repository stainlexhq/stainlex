/**
 * The condition of an R2 `put` (F48 M17, raw 14 G3, R2-WORKERS): the `R2Conditional` member the history store sets. The
 * binding stores nothing and `put` answers `null` when it fails.
 */
export interface IR2Conditional {
  /** Writes only when the key's current ETag is this. */
  etagMatches: string;
}
