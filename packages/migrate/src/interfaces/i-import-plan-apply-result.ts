import type { IImportUndo } from './i-import-undo.js';

/**
 * What applying an import plan did (M19 design §3.1 step 4).
 */
export interface IImportPlanApplyResult {
  /** Whether the plan's moves and removes ran; `false` when the import had an Error and the sources stay. */
  isSourceRetired: boolean;
  /** The command that undoes what was applied. */
  undo: IImportUndo;
}
