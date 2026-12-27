import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when an import source's file cannot be read as the format it must be in, such as a
 * Stainless workspace file that is not a JSON object.
 *
 * @remarks
 * Exit `1`: the file is the user's input, and nothing is planned from a file stainlex cannot read,
 * so nothing is written or moved. The same file would stop a Stainless run too.
 */
export class ImportSourceUnreadableException extends DomainException {
  readonly code = 'importSourceUnreadable';

  readonly exitCode = 1;

  /**
   * @param path - the file, as a POSIX path.
   * @param reason - why it cannot be read, as a phrase.
   */
  constructor(
    readonly path: string,
    readonly reason: string,
  ) {
    super(`${path} cannot be imported: ${reason}. Fix the file, then run the import again.`, [
      path,
    ]);
  }
}
