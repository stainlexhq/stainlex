/**
 * One R2 object's metadata, as `put` and `list` give it (F48, M16 appendix §A.3, facts G9): only the members the report
 * and history stores read.
 */
export interface IR2Object {
  /** The object's key. */
  key: string;
  /** The object's ETag, as `etagMatches` takes it. */
  etag: string;
}
