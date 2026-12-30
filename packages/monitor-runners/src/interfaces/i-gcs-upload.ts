/** The request a Cloud Storage upload sends: its kind, its `Content-Type` and its body (F50, task 1730). */
export interface IGcsUpload {
  /** The `uploadType` query parameter: `media` sends the data alone, `multipart` the metadata with it. */
  uploadType: 'media' | 'multipart';
  /** The request's `Content-Type`. */
  contentType: string;
  /** The request's body. */
  body: Uint8Array;
}
