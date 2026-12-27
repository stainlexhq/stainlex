import { UndoShellKind } from '../enums/undo-shell-kind.enum.js';
import type { IUndoShell } from '../ports/undo-shell.port.js';

/**
 * Writes an import's undo for PowerShell, 5.1 (what Windows ships) and 7.
 *
 * @remarks
 * - Files are changed with .NET calls on `$PWD`, not with cmdlets: in 5.1 `Copy-Item` and
 *   `Remove-Item` look in the wrong place when the current folder's name holds `[` or `]`. A folder
 *   that is not empty is refused, where `Remove-Item` would ask whether to delete it all.
 * - PowerShell has no `<`, and its pipe re-encodes bytes, so the index entries are fed to git by
 *   `cmd`, which every Windows has.
 */
export class PowershellUndoShell implements IUndoShell {
  readonly kind = UndoShellKind.powershell;

  /** In single quotes, each `'` doubled. */
  quote(path: string): string {
    return `'${path.replaceAll("'", "''")}'`;
  }

  /**
   * @inheritdoc
   *
   * @remarks The file is stainlex's own (`.stainlex/backup.index`), so its path needs no quotes
   *   inside `cmd`, whose quoting PowerShell 5.1 would break.
   */
  restoreIndex(indexFile: string): string {
    return `cmd /c 'git update-index -z --index-info < ${indexFile.replaceAll('/', '\\')}'`;
  }

  /** @inheritdoc */
  deleteFiles(paths: readonly string[]): string {
    return this.callEach('[IO.File]::Delete', paths);
  }

  /** @inheritdoc */
  makeDirectories(paths: readonly string[]): string {
    return `$null = ${this.callEach('[IO.Directory]::CreateDirectory', paths, '; $null = ')}`;
  }

  /** @inheritdoc */
  copyFile(from: string, to: string): string {
    return `[IO.File]::Copy((${this.toFullPath(from)}), (${this.toFullPath(to)}), $true)`;
  }

  /** @inheritdoc */
  deleteEmptyDirectories(paths: readonly string[]): string {
    return this.callEach('[IO.Directory]::Delete', paths);
  }

  /** One call per path, on one line. */
  private callEach(method: string, paths: readonly string[], separator = '; '): string {
    return paths.map((path) => `${method}(${this.toFullPath(path)})`).join(separator);
  }

  /** The path under PowerShell's current location, which .NET does not follow by itself. */
  private toFullPath(path: string): string {
    return `"$PWD/" + ${this.quote(path)}`;
  }
}
