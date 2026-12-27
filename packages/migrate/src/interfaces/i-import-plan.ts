import type { IImportChecklistItem } from './i-import-checklist-item.js';
import type { IImportFileChange } from './i-import-file-change.js';

/**
 * Everything one import would change, computed without writing anything (M19 design §4.1).
 *
 * @remarks
 * A plan is data, so `migrate` can print it as a preview and `init` can apply it through the same
 * guard and apply step. The same inputs always give the same plan (P3).
 */
export interface IImportPlan {
  /** Where `stainlex.yml` is written, absolute. */
  configPath: string;
  /** The whole `stainlex.yml`, or `null` when the file already holds exactly these bytes. */
  configText: string | null;
  /** The whole `.stainlex/workspace.json`, or `null` when the import writes none. */
  workspaceFile: string | null;
  /** Where the workspace file is written, absolute, or `null` when the import writes none. */
  workspaceFilePath: string | null;
  /** The other files the import writes, moves or removes, in the order the plan lists them. */
  fileChanges: readonly IImportFileChange[];
  /** The steps outside the repository the user takes by hand, in a stable order. */
  checklist: readonly IImportChecklistItem[];
  /**
   * The imported configs a later command has to name with `--config`, absolute, because discovery
   * finds none by itself; absent or empty when it does.
   */
  unnamedConfigPaths?: readonly string[];
  /**
   * Whether a Stainless import sets `skip: true` on a CLI that cannot be built (R92), so the source's own
   * config does not lint as the imported one does; absent for any other source.
   */
  isCliSkipped?: boolean;
}
