import type { IListedFile } from '../interfaces/i-listed-file.js';
import type { IPublishOptions } from '../interfaces/i-publish-options.js';
import type { IPublishedFile } from '../interfaces/i-published-file.js';

/**
 * The store the public page is written to (F50, design part 1 §3 and §5.1): a folder, S3 or a store like it, Cloud
 * Storage, or the R2 store's binding.
 *
 * @remarks
 * Two writers may publish at once, so a store must honour the conditions of {@link write}; one that ignores them is
 * refused before the first publish.
 */
export interface IPublishTarget {
  /**
   * Reads one file.
   *
   * @param key - the file's key, such as `publish.json`.
   * @returns the text and entity tag, or `null` when there is no such file; every other failure rejects.
   */
  read(key: string): Promise<IPublishedFile | null>;

  /**
   * Reads one file that is no text, such as the team's logo.
   *
   * @param key - the file's key.
   * @returns the bytes as they were written, or `null` when there is no such file; every other failure rejects.
   */
  readBytes(key: string): Promise<Uint8Array<ArrayBuffer> | null>;

  /**
   * Writes one file whole.
   *
   * @param key - the file's key.
   * @param body - the bytes to keep.
   * @param options - the media type and cache header, and the condition, if any, the write needs.
   * @returns the new entity tag; `null` when the condition did not hold, nothing written; every other failure rejects.
   */
  write(key: string, body: Uint8Array, options: IPublishOptions): Promise<string | null>;

  /**
   * Lists every file under a prefix.
   *
   * @param prefix - the key prefix, such as `emergency/`; empty for the whole store.
   * @returns the full keys, their entity tags and when each was written, across every page of the listing.
   */
  list(prefix: string): Promise<IListedFile[]>;

  /**
   * Deletes one file; an absent key is not an error.
   *
   * @param key - the file's key.
   */
  delete(key: string): Promise<void>;
}
