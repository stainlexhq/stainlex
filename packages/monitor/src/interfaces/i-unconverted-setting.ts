import type { ImportSource } from '../enums/import-source.enum.js';

/**
 * A setting the importer could not convert, listed under the check's `unconverted:` (F48, M17 design 2 §8.6, appendix
 * §A.5). The loader raises one `Monitor/CheckUnconverted` Note per check that has the list; nothing else reads it. It
 * holds what was found and where, never the source's values or JSON. Deleting the entry marks it handled.
 */
export interface IUnconvertedSetting {
  /** The tool the check was imported from. */
  from: ImportSource;
  /** The source key, its path with the array indexes left out, such as `environments.verify_ssl`. */
  field: string;
  /** The RFC 6901 JSON Pointer to the source value, as the import report names it. */
  sourcePath: string;
  /** What was found, as the import report says it. */
  reason: string;
  /** What to do by hand. */
  action: string;
}
