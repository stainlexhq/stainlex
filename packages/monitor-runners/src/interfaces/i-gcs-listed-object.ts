/**
 * One object as a Cloud Storage listing names it (F50, task 1730).
 *
 * @remarks
 * The generation stands where S3 has an ETag: Cloud Storage takes `If-Match` only on requests that read, and advises
 * generations over ETags (https://docs.cloud.google.com/storage/docs/request-preconditions, retrieved 2026-12-29).
 */
export interface IGcsListedObject {
  /** The object's name, with its folders. */
  name: string;
  /** The object's generation, as a read or a write of the object gives it. */
  generation: string;
  /**
   * When the object was last changed (`updated`); a change of its metadata alone counts too
   * (https://docs.cloud.google.com/storage/docs/json_api/v1/objects, retrieved 2026-12-29).
   */
  modifiedAt: Date;
  /** How many bytes the object has (`size`, a decimal string there). */
  sizeBytes: number;
}
