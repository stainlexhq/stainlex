/**
 * One Cloud Storage object to write (F48, M16 appendix §A.3).
 */
export interface IGcsObjectWrite {
  /** The bucket. */
  bucket: string;
  /** The object's name, with its folders. */
  name: string;
  /** The object's text, or its bytes. */
  body: string | Uint8Array;
  /** The object's `Content-Type`. */
  contentType: string;
  /**
   * The `Cache-Control` the object is served with. Without it Cloud Storage serves a public object with
   * `public, max-age=3600` (https://docs.cloud.google.com/storage/docs/json_api/v1/objects/insert, retrieved
   * 2026-12-29).
   */
  cacheControl?: string;
  /**
   * The generation the object must still have; `'0'` writes only when no live object of that name exists, and
   * `null` writes over whatever is there.
   */
  ifGenerationMatch: string | null;
}
