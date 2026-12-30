import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when `status init` would write over a file (F50, design part 1 §0.1).
 *
 * @remarks
 * Exit `1`, as `monitor init` in the same case. It is raised before the key is asked for, and nothing is written.
 */
export class StatusFilesExistException extends DomainException {
  readonly code = 'statusFilesExist';

  readonly exitCode = 1;

  /** @param paths - the files that are in the way, relative to the start directory. */
  constructor(readonly paths: readonly string[]) {
    super(
      `Already here: ${paths.join(', ')}. init never writes over a file, so nothing was written. Run it in an empty folder, or move the old files away first.`,
    );
  }
}
