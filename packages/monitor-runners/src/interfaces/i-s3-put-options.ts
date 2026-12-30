/**
 * The options of an S3 conditional write (F48 M17, design §1.3 S3-COND): the object's media type, its cache header,
 * and the `If-Match` or `If-None-Match` request header; set one precondition.
 */
export interface IS3PutOptions {
  /** The object's media type. */
  contentType: string;
  /** The `Cache-Control` the object is served with; without it S3 serves none. */
  cacheControl?: string;
  /** Writes only when the key's current ETag is this (`If-Match`): a replace of what was read. */
  ifMatch?: string;
  /** Writes only when the key does not exist (`If-None-Match: *`): a create-only write. */
  ifNoneMatch?: '*';
}
