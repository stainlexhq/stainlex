import type { UndoShellKind } from '../enums/undo-shell-kind.enum.js';

/**
 * The undo of an applied import, printed in its summary (M19 design §3.3).
 */
export interface IImportUndo {
  /** The directory the commands run in, absolute and POSIX: the import's root. */
  directory: string;
  /** The shell the commands are written for. */
  shell: UndoShellKind;
  /**
   * The commands, run in order, that restore the tree to its bytes before the import. Paths are
   * relative to `directory` and quoted for `shell`. Before the import is committed only; after it,
   * the undo is `git revert`.
   */
  commands: readonly string[];
}
