import type { IFoundStainlessFile } from '@stainlex/config';

/**
 * The Stainless config-repo files one import reads, found by the catalogue scan (M19 design
 * appendix §5.1).
 */
export interface IStainlessImportSources {
  /** The configs found in the start directory, absolute, in catalogue order (`stainless.yml` first). */
  configPaths: readonly string[];
  /** The nearest Stainless workspace file, the one Stainless itself would read; `null` when none. */
  workspaceFile: IFoundStainlessFile | null;
  /**
   * The other Stainless workspace files of the same project (two forms in one directory), absolute
   * and sorted; the import removes them, as the nearest one supersedes them.
   */
  supersededWorkspacePaths: readonly string[];
  /** The project directory: the workspace file's project root, or the start directory. Absolute. */
  projectRoot: string;
  /** Every file found, absolute and sorted: the import's markers. */
  markerPaths: readonly string[];
}
