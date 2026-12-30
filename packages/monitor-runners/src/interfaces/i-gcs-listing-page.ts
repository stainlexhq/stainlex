import type { IGcsListedObject } from './i-gcs-listed-object.js';

/**
 * One page of a Cloud Storage object listing (objects.list), reduced to what the client reads.
 */
export interface IGcsListingPage {
  /** The names of the page's objects. */
  names: string[];
  /** The page's objects that came with a generation and a modification time, as every one should. */
  objects: IGcsListedObject[];
  /** The token of the next page; `null` on the last. */
  nextPageToken: string | null;
}
