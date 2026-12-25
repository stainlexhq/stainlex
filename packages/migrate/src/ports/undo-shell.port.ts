import type { UndoShellKind } from '../enums/undo-shell-kind.enum.js';

/**
 * Writes the commands of an import's undo for one shell (M19 design §3.3), so what is printed can be
 * pasted into the shell the user has.
 *
 * @remarks
 * Every path is relative to the directory the undo runs in, with forward slashes, which git,
 * POSIX shells and PowerShell all take. Each command is one line, and changes only the paths it is
 * given.
 */
export interface IUndoShell {
  /** The shell the commands are for. */
  readonly kind: UndoShellKind;

  /**
   * Quotes a path so the shell passes it to a command unchanged.
   *
   * @param path - the path.
   * @returns the quoted path.
   */
  quote(path: string): string;

  /**
   * Puts index entries back from the file `--allow-dirty` kept them in.
   *
   * @param indexFile - the `git ls-files -s -z` output.
   * @returns the command.
   */
  restoreIndex(indexFile: string): string;

  /**
   * Deletes files; one that is already gone is not a failure.
   *
   * @param paths - the files, at least one.
   * @returns the command.
   */
  deleteFiles(paths: readonly string[]): string;

  /**
   * Makes directories and their parents; one that exists is not a failure.
   *
   * @param paths - the directories, at least one.
   * @returns the command.
   */
  makeDirectories(paths: readonly string[]): string;

  /**
   * Copies one file over another.
   *
   * @param from - the file.
   * @param to - where it goes; its directory exists.
   * @returns the command.
   */
  copyFile(from: string, to: string): string;

  /**
   * Deletes directories that are empty, and never one that holds a file.
   *
   * @param paths - the directories, a child before its parent, at least one.
   * @returns the command.
   */
  deleteEmptyDirectories(paths: readonly string[]): string;
}
