import type { IGcsListedObject } from './i-gcs-listed-object.js';
import type { IGcsObjectRead } from './i-gcs-object-read.js';
import type { IGcsObjectWrite } from './i-gcs-object-write.js';
import type { IGcsWriteResult } from './i-gcs-write-result.js';

/**
 * The Cloud Storage calls the Cloud Run runner's stores make (F48, M16 appendix §A.3).
 *
 * @remarks
 * `JsonApiGcsObjectClient` is the production adapter. A refused or failed call is a result, never a rejection, so a
 * store decides what it means.
 */
export interface IGcsObjectClient {
  /**
   * Reads one object and its generation.
   *
   * @param bucket - the bucket.
   * @param name - the object's name.
   * @returns the text and generation; neither when the object is missing, and the problem when it could not be read.
   */
  read(bucket: string, name: string): Promise<IGcsObjectRead>;

  /**
   * Reads one object that is no text (F50, task 1753).
   *
   * @param bucket - the bucket.
   * @param name - the object's name.
   * @returns the bytes; `null` when the object is missing; rejects when it cannot be read.
   */
  readBytes(bucket: string, name: string): Promise<Uint8Array<ArrayBuffer> | null>;

  /**
   * Writes one object, only while its generation is the one given.
   *
   * @param object - the object, with the generation it must still have.
   * @returns whether it was written, whether the precondition failed, why not, and its new generation.
   */
  write(object: IGcsObjectWrite): Promise<IGcsWriteResult>;

  /**
   * Writes one object that is too large to hold in memory, piece by piece (F50, task 1769). It is there whole once the last
   * piece is, and not before.
   *
   * @param bucket - the bucket.
   * @param name - the object's name.
   * @param pieces - its bytes, each piece but the last of `uploadPieceBytes`.
   * @param contentType - the object's media type.
   * @returns once the object is in place; rejects otherwise, with whatever was there before untouched.
   */
  writePieces(
    bucket: string,
    name: string,
    pieces: AsyncIterable<Uint8Array>,
    contentType: string,
  ): Promise<void>;

  /**
   * Lists the names of the objects under a prefix.
   *
   * @param bucket - the bucket.
   * @param prefix - the names' common start.
   * @returns every name, across pages; rejects when a page cannot be read.
   */
  list(bucket: string, prefix: string): Promise<string[]>;

  /**
   * Lists the objects under a prefix with their generations and modification times (F50, tasks 1730 and 1732).
   *
   * @param bucket - the bucket.
   * @param prefix - the names' common start; empty for the whole bucket.
   * @returns every object, across pages; rejects when a page cannot be read or names an object without a generation or
   *   a modification time.
   */
  listObjects(bucket: string, prefix: string): Promise<IGcsListedObject[]>;

  /**
   * Deletes one object.
   *
   * @param bucket - the bucket.
   * @param name - the object's name.
   * @returns once the object is gone, a missing one included; rejects when it cannot be deleted.
   */
  delete(bucket: string, name: string): Promise<void>;
}
