/**
 * Where in a source file an `Import/*` finding points.
 */
export interface IImportFindingSite {
  /** The source file, absolute and POSIX. */
  file: string;
  /** The 1-based line, or `null` when the item has none. */
  line: number | null;
}
