import type { IObjectRead } from './i-object-read.js';
import type { IS3ListedObject } from './i-s3-listed-object.js';
import type { IS3PutOptions } from './i-s3-put-options.js';

/**
 * The calls the S3 stores make on a bucket (F48, M16 appendix §A.3): only the members the adapters use, so a spec
 * binds a fake and the Lambda entry binds `AwsSdkS3ObjectClient`.
 */
export interface IS3ObjectClient {
  /**
   * Reads one object's text.
   *
   * @param bucket - the bucket's name.
   * @param key - the object's key.
   * @returns the object's UTF-8 text, or `null` when the key does not exist; every other failure rejects.
   */
  getObject(bucket: string, key: string): Promise<string | null>;

  /**
   * Writes one object whole, replacing any under the key.
   *
   * @param bucket - the bucket's name.
   * @param key - the object's key.
   * @param body - the text to keep.
   * @param contentType - the object's media type.
   * @returns once the object is in place; rejects with the cause otherwise.
   */
  putObject(bucket: string, key: string, body: string, contentType: string): Promise<void>;

  /**
   * Reads one object's text with its ETag (F48 M17, design §1.3 S3-COND).
   *
   * @param bucket - the bucket's name.
   * @param key - the object's key.
   * @returns the text and ETag, or `null` when the key does not exist; every other failure rejects.
   */
  readObject(bucket: string, key: string): Promise<IObjectRead | null>;

  /**
   * Reads one object that is no text (F50, task 1753).
   *
   * @param bucket - the bucket's name.
   * @param key - the object's key.
   * @returns the object's bytes, or `null` when the key does not exist; every other failure rejects.
   */
  readObjectBytes(bucket: string, key: string): Promise<Uint8Array<ArrayBuffer> | null>;

  /**
   * Writes one object whole when a precondition holds (F48 M17, design §1.3 S3-COND).
   *
   * @param bucket - the bucket's name.
   * @param key - the object's key.
   * @param body - the text to keep.
   * @param options - the object's media type and the `If-Match` or `If-None-Match` the write needs.
   * @returns `true` once written; `false` when S3 refused the precondition (412), nothing written; every other
   *   failure rejects.
   */
  putObjectIf(bucket: string, key: string, body: string, options: IS3PutOptions): Promise<boolean>;

  /**
   * Writes one object's bytes whole and gives its new ETag (F50, task 1730).
   *
   * @param bucket - the bucket's name.
   * @param key - the object's key.
   * @param body - the bytes to keep.
   * @param options - the object's media type and cache header, and the condition, if any, the write needs.
   * @returns the new ETag; `null` when S3 refused the condition, nothing written; every other failure rejects.
   */
  writeObject(
    bucket: string,
    key: string,
    body: Uint8Array,
    options: IS3PutOptions,
  ): Promise<string | null>;

  /**
   * Writes one object that is too large to hold in memory, piece by piece (F50, task 1769). It is there whole once the last
   * piece is, and not before.
   *
   * @param bucket - the bucket's name.
   * @param key - the object's key.
   * @param pieces - its bytes, each piece but the last of `uploadPieceBytes`.
   * @param contentType - the object's media type.
   * @returns once the object is in place; rejects otherwise, with whatever was there before untouched.
   */
  writePieces(
    bucket: string,
    key: string,
    pieces: AsyncIterable<Uint8Array>,
    contentType: string,
  ): Promise<void>;

  /**
   * Lists every key under a prefix.
   *
   * @param bucket - the bucket's name.
   * @param prefix - the key prefix, such as `reports/`.
   * @returns the full keys, across every page.
   */
  listKeys(bucket: string, prefix: string): Promise<string[]>;

  /**
   * Lists every object under a prefix with its ETag, modification time and size (F50, tasks 1730 and 1732).
   *
   * @param bucket - the bucket's name.
   * @param prefix - the key prefix; empty for the whole bucket.
   * @returns every object, across every page; rejects when the store names one without one of them.
   */
  listObjects(bucket: string, prefix: string): Promise<IS3ListedObject[]>;

  /**
   * Deletes one object; an absent key is not an error.
   *
   * @param bucket - the bucket's name.
   * @param key - the object's key.
   */
  deleteObject(bucket: string, key: string): Promise<void>;
}
