import type { StainlessSearchScope } from '../enums/stainless-search-scope.enum.js';

/**
 * One kind of Stainless config-repo file the scan looks for.
 */
export interface IStainlessFileCatalogueEntry {
  /**
   * The file's name relative to the searched directory, POSIX-separated. A leading `*` matches any
   * file name ending in the rest (`*.stainless.yml`); nothing else is a pattern.
   */
  name: string;
  /** Which directories the scan looks in. */
  searchScope: StainlessSearchScope;
}
