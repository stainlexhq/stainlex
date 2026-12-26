/**
 * Where and how an import's files are changed, as the working-tree guard resolved it (M19 design
 * §3.3).
 */
export interface IImportApplyScope {
  /**
   * The import's root, absolute: the git working tree's root, or outside git the deepest directory
   * holding the start directory and every touched file. Undo commands run here and backups go under
   * it.
   */
  rootDirectory: string;
  /** Whether the root is a git working tree, so tracked files are moved with `git mv` and `git rm`. */
  isInWorkTree: boolean;
  /** Whether `--allow-dirty` was passed, so touched files are backed up first. */
  isDirtyAllowed: boolean;
  /** The existing files the plan moves, deletes or overwrites, absolute, in plan order. */
  touchedPaths: readonly string[];
  /** The touched files git tracks, absolute; empty outside a working tree. */
  trackedPaths: readonly string[];
  /**
   * The git options (`-c core.autocrlf=…`) each touched file's `git restore` needs to write exactly
   * the bytes that were on disk, by absolute path: none for a file the user's own settings give
   * back. Empty when the undo copies backups instead.
   */
  restoreOptions: ReadonlyMap<string, readonly string[]>;
}
