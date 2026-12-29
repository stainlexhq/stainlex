import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a file cannot be restored: it is not there, is damaged, was written by a newer stainlex, holds no status page,
 * or holds another one (F50, design part 3 §16.2).
 *
 * @remarks
 * Exit `1`. The database of the server is as it was.
 */
export class BackupUnusableException extends DomainException {
  readonly code = 'statusBackupUnusable';

  readonly exitCode = 1;

  /**
   * @param backupPath - the file as given.
   * @param reason - what is wrong with it, as the end of a sentence without its full stop.
   */
  constructor(backupPath: string, reason: string) {
    super(`${backupPath} cannot be restored: ${reason}. Nothing was changed.`);
  }
}
