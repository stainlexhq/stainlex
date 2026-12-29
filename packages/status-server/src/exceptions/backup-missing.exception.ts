import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a backup fails and the last good one is over a day old (F50, appendix 2 §H).
 *
 * @remarks
 * Exit `1`. The page and the admin go on.
 */
export class BackupMissingException extends DomainException {
  readonly code = 'Status/BackupMissing';

  readonly exitCode = 1;

  /**
   * @param lastBackup - when the last good one was made, in words; `null` when none is known.
   * @param reason - why the newest try failed.
   */
  constructor(lastBackup: string | null, reason: string) {
    const last = lastBackup === null ? 'None is known' : `The last one is of ${lastBackup}`;
    super(`There is no good backup of the last day. ${last}. The newest try failed: ${reason}`);
  }
}
