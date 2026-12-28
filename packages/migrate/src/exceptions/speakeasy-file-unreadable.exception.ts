import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a Speakeasy file the importer must read is not a YAML mapping, so nothing in it can be
 * mapped.
 *
 * @remarks
 * Exit `2`, invalid usage (F42): the file is the user's, and the fix is theirs. Nothing was written.
 */
export class SpeakeasyFileUnreadableException extends DomainException {
  readonly code = 'speakeasyFileUnreadable';

  readonly exitCode = 2;

  /**
   * @param filePath - the file that cannot be read.
   * @param reason - what is wrong, worded for the user and ending without a full stop.
   */
  constructor(
    readonly filePath: string,
    reason: string,
  ) {
    super(`Cannot import ${filePath}: ${reason}.`, [filePath]);
  }
}
