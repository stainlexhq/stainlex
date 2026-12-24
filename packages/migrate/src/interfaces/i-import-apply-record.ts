import type { IImportApplyScope } from './i-import-apply-scope.js';

/**
 * What applying an import changed, from which its undo command is built (M19 design §3.3).
 */
export interface IImportApplyRecord {
  /** The scope the import was applied in. */
  scope: IImportApplyScope;
  /** Files that did not exist before the import and do now (writes and move destinations), absolute. */
  createdFiles: readonly string[];
  /**
   * Directories the import created, absolute, in creation order (a parent before its child), the
   * backup folder's included; the undo removes them once they are empty.
   */
  createdDirectories: readonly string[];
}
