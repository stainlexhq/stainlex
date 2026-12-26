import { DomainException } from '@stainlex/diagnostics';

import {
  importBackupDirectory,
  importAllowDirtyFlag,
} from '../constants/import-working-tree.constant.js';
import type { IImportUnsafeFile } from '../interfaces/i-import-unsafe-file.js';

/**
 * Raised when an import would move, delete or overwrite a file git cannot restore: a file that is
 * modified, staged with changes or untracked, or any existing file outside a git working tree (M19
 * design §3.3).
 *
 * @remarks
 * Exit `2`, invalid usage (F42): nothing has been changed. The user commits or stashes the files, or
 * passes `--allow-dirty` to back them up first. The message names every file.
 */
export class ImportWorkingTreeUnsafeException extends DomainException {
  readonly code = 'importWorkingTreeUnsafe';

  readonly exitCode = 2;

  /**
   * @param directory - the working tree's root, or outside git the directory the import ran in, as
   *   a POSIX path.
   * @param isInWorkTree - whether the directory is in a git working tree.
   * @param unsafeFiles - the files git cannot restore; outside a working tree, every existing file
   *   the import would change.
   */
  constructor(
    readonly directory: string,
    readonly isInWorkTree: boolean,
    readonly unsafeFiles: readonly IImportUnsafeFile[],
  ) {
    const forceHint = `or pass ${importAllowDirtyFlag} to copy them to ${importBackupDirectory}/ first and change them anyway`;
    const listed = unsafeFiles.map((file) => `${file.path} (${file.reason})`).join(', ');
    super(
      isInWorkTree
        ? `The import would change files git cannot restore in ${directory}: ${listed}. Commit or stash them first, ${forceHint}.`
        : `${directory} is not in a git working tree, so git cannot restore the files the import would change: ${listed}. Run it inside a git repository, ${forceHint}.`,
      [directory],
    );
  }
}
