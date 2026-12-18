/** One stored object as a read gives it (F48 M17, design §1.3 S3-COND, R2-WORKERS): its text and the ETag a replace is conditioned on. */
export interface IObjectRead {
  /** The object's UTF-8 text. */
  text: string;
  /** The object's ETag, to pass back as the revision of a replace. */
  etag: string;
}
