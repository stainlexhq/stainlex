/** The metadata part of a Cloud Storage `multipart` upload, reduced to what the client sets (F50, task 1730). */
export interface IGcsUploadMetadata {
  /** The object's name, with its folders. */
  name: string;
  /** The object's `Content-Type`. */
  contentType: string;
  /** The `Cache-Control` the object is served with. */
  cacheControl: string;
}
