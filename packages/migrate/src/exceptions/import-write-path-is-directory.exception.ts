import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when an import plan would write a file where a directory is (M19 design §3.3).
 *
 * @remarks
 * Exit `2`, invalid usage (F42): found by the working-tree guard before anything is changed, and
 * `--allow-dirty` does not override it, because no file can replace a directory. The user moves or renames
 * the directory and runs again.
 */
export class ImportWritePathIsDirectoryException extends DomainException {
  readonly code = 'importWritePathIsDirectory';

  readonly exitCode = 2;

  /**
   * @param path - the directory at the planned file's path, as a POSIX path.
   */
  constructor(readonly path: string) {
    super(
      `The import would write the file ${path}, but a directory is there. Move or rename the directory, and run again.`,
      [path],
    );
  }
}
