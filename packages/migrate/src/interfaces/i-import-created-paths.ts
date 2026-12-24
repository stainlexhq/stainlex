/**
 * What applying an import has created so far, gathered as it goes, for the undo (M19 design §3.3).
 */
export interface IImportCreatedPaths {
  /** Files that did not exist before the apply, absolute, in creation order. */
  files: string[];
  /** Directories the apply made, absolute, parent first. */
  directories: string[];
}
