/**
 * The undo of an applied import, printed in its summary (M19 design §3.3).
 */
export interface IImportUndo {
  /** The directory the commands run in, absolute: the import's root. */
  directory: string;
  /**
   * POSIX shell commands, run in order, that restore the tree to its bytes before the import. Paths
   * are relative to `directory` and single-quoted. Before the import is committed only; after it,
   * the undo is `git revert`.
   */
  commands: readonly string[];
}
