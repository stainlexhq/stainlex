import type { IObjectRead } from './i-object-read.js';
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
   * Lists every key under a prefix.
   *
   * @param bucket - the bucket's name.
   * @param prefix - the key prefix, such as `reports/`.
   * @returns the full keys, across every page.
   */
  listKeys(bucket: string, prefix: string): Promise<string[]>;

  /**
   * Deletes one object; an absent key is not an error.
   *
   * @param bucket - the bucket's name.
   * @param key - the object's key.
   */
  deleteObject(bucket: string, key: string): Promise<void>;
}
