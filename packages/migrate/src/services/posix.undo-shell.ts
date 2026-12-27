import { UndoShellKind } from '../enums/undo-shell-kind.enum.js';
import type { IUndoShell } from '../ports/undo-shell.port.js';

/**
 * Writes an import's undo for a POSIX shell, Git Bash on Windows included.
 */
export class PosixUndoShell implements IUndoShell {
  readonly kind = UndoShellKind.posix;

  /** In single quotes, each `'` written `'\''`. */
  quote(path: string): string {
    return `'${path.replaceAll("'", String.raw`'\''`)}'`;
  }

  /** @inheritdoc */
  restoreIndex(indexFile: string): string {
    return `git update-index -z --index-info < ${this.quote(indexFile)}`;
  }

  /** @inheritdoc */
  deleteFiles(paths: readonly string[]): string {
    return `rm -f -- ${this.quoteAll(paths)}`;
  }

  /** @inheritdoc */
  makeDirectories(paths: readonly string[]): string {
    return `mkdir -p -- ${this.quoteAll(paths)}`;
  }

  /** @inheritdoc */
  copyFile(from: string, to: string): string {
    return `cp -p -- ${this.quote(from)} ${this.quote(to)}`;
  }

  /** @inheritdoc */
  deleteEmptyDirectories(paths: readonly string[]): string {
    return `rmdir -- ${this.quoteAll(paths)}`;
  }

  /** The paths quoted, separated by spaces. */
  private quoteAll(paths: readonly string[]): string {
    return paths.map((path) => this.quote(path)).join(' ');
  }
}
