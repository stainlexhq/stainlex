import type { IStainlessFileCatalogueEntry } from './i-stainless-file-catalogue-entry.js';

/**
 * A Stainless config-repo file the scan found.
 */
export interface IFoundStainlessFile {
  /** The file's absolute path, POSIX-separated. */
  path: string;
  /** The catalogue entry that matched it. */
  entry: IStainlessFileCatalogueEntry;
}
