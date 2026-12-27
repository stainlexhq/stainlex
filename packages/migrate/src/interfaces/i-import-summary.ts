import type { ImportSource } from '../enums/import-source.enum.js';
import type { IImportChecklistItem } from './i-import-checklist-item.js';
import type { IImportFileSummary } from './i-import-file-summary.js';
import type { IImportUndo } from './i-import-undo.js';

/**
 * What an import planned or did, the `import` member of the `init` and `migrate` results (M19
 * design §3.1 step 4, §3.2, appendix §9). Its findings are the result's `diagnostics`.
 */
export interface IImportSummary {
  /** The source imported. */
  source: ImportSource;
  /**
   * The `stainlex.yml` already there, relative and POSIX, which `--write` never replaces with this
   * foreign import, so the run only shows what the source maps to; `null` when nothing is in the way.
   */
  existingConfigPath: string | null;
  /** Every file written, moved or removed, in the order the apply step changes them. */
  fileChanges: readonly IImportFileSummary[];
  /** The steps outside the repository the user takes by hand (**Outside the repository**). */
  checklist: readonly IImportChecklistItem[];
  /** Whether the sources were moved and removed; `false` when the import had an Error or was only previewed. */
  isSourceRetired: boolean;
  /** The commands that undo what was applied, or `null` when nothing was (a preview, or a config that did not load). */
  undo: IImportUndo | null;
}
