import type { IR2ListOptions } from './i-r2-list-options.js';
import type { IR2Object } from './i-r2-object.js';
import type { IR2ObjectBody } from './i-r2-object-body.js';
import type { IR2Objects } from './i-r2-objects.js';
import type { IR2PutOptions } from './i-r2-put-options.js';

/**
 * The Worker's R2 binding (F48, M16 appendix §A.3, facts G9): only the members the report store calls, in the
 * binding's own shape, so the entry passes the binding itself and a spec passes `InMemoryR2Bucket`.
 */
export interface IR2Bucket {
  /**
   * Writes one object whole, replacing any under the key.
   *
   * @param key - the object's key.
   * @param value - the text to keep.
   * @param options - the object's HTTP metadata.
   * @returns the stored object's metadata; `null` only when the `onlyIf` condition fails, which only the history
   *   store sets.
   */
  put(key: string, value: string, options: IR2PutOptions): Promise<IR2Object | null>;

  /**
   * Reads one object.
   *
   * @param key - the object's key.
   * @returns the object with its body; `null` when the key does not exist.
   */
  get(key: string): Promise<IR2ObjectBody | null>;

  /**
   * Lists one page of the keys under a prefix.
   *
   * @param options - the prefix and, after the first page, the cursor.
   * @returns the page: up to 1,000 objects, and whether more follow.
   */
  list(options: IR2ListOptions): Promise<IR2Objects>;

  /**
   * Deletes objects; an absent key is not an error.
   *
   * @param keys - up to 1,000 keys.
   * @returns once they are gone.
   */
  delete(keys: string[]): Promise<void>;
}
