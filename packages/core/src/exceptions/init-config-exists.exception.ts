import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a `stainlex.yml` appears between `init`'s check that there is none and its write.
 *
 * @remarks
 * Exit `2`, invalid usage: `init` never overwrites (F9), so the existing file is left byte for byte
 * as it was.
 */
export class InitConfigExistsException extends DomainException {
  readonly code = 'initConfigExists';

  readonly exitCode = 2;

  /**
   * @param existingPath - the file that is in the way, absolute and POSIX.
   */
  constructor(readonly existingPath: string) {
    super(
      `${existingPath} already exists, and init never overwrites a file. Run init again to use it.`,
      [existingPath],
    );
  }
}
