import type { ImportSource } from '../enums/import-source.enum.js';

/**
 * One import source found by an importer's `detect` (M19 design §4.1).
 */
export interface IImportSourceMatch {
  /** The source found. */
  source: ImportSource;
  /** The project directory the source describes, absolute; the import's files are planned from here. */
  rootDirectory: string;
  /** The files that identified the source, absolute, in a stable order; printed when several sources are found. */
  markerPaths: readonly string[];
  /** The OpenAPI specs the source names, absolute, in a stable order. */
  specPaths: readonly string[];
  /** The APIs the source holds, in a stable order. More than one means the user must pick one with `--api`. */
  apiNames: readonly string[];
}
