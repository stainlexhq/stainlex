/** One object as an S3 listing names it (F50, task 1730). */
export interface IS3ListedObject {
  /** The object's full key. */
  key: string;
  /** The object's ETag with its quotes, as a read or a write of the object gives it. */
  etag: string;
  /** When the object was last written (`LastModified`). */
  modifiedAt: Date;
  /** How many bytes the object has (`Size`). */
  sizeBytes: number;
}
