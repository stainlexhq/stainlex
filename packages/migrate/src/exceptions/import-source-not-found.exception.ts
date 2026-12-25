import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when `--from <source>` names a source whose markers are not in the start directory.
 *
 * @remarks
 * Exit `2`, invalid usage (F42): the user asked for a source that is not there, so nothing is
 * planned. Detecting without `--from` never raises it: no source found falls back to the spec
 * bootstrap (M19 design §3.1).
 */
export class ImportSourceNotFoundException extends DomainException {
  readonly code = 'importSourceNotFound';

  readonly exitCode = 2;

  /**
   * @param source - the source `--from` named.
   * @param startDirectory - where its markers were looked for, as a POSIX path.
   */
  constructor(
    readonly source: string,
    readonly startDirectory: string,
  ) {
    super(
      `--from ${source} names a source that is not in ${startDirectory}: none of its marker files were found. Run without --from to detect the source, or run in the directory that holds it.`,
      [startDirectory],
    );
  }
}
