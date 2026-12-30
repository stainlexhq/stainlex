import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a backup was sent that cannot be relied on (F50, design part 3 §16.2).
 *
 * @remarks
 * Exit `1`. The database and the older backups are as they were.
 */
export class BackupFailedException extends DomainException {
  readonly code = 'backupFailed';

  readonly exitCode = 1;

  /** @param reason - what is wrong, as a whole sentence without an address of a person. */
  constructor(reason: string) {
    super(`No backup was made. ${reason}`);
  }
}
