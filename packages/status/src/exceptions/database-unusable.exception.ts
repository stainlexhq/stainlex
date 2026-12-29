import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when the status database cannot be opened, read or written: its folder is missing, or it is damaged, locked by
 * another process, or on a disk SQLite cannot use safely (F50, appendix 2 §H).
 *
 * @remarks
 * Exit `1`. It is about the file as a whole. A statement the database refuses, such as a repeated id, is not this: its
 * own error goes to the caller, who may expect it.
 */
export class DatabaseUnusableException extends DomainException {
  readonly code = 'Status/DatabaseUnusable';

  readonly exitCode = 1;

  /**
   * @param databasePath - the database file as given.
   * @param reason - what is wrong with it, as the end of a sentence without its full stop.
   */
  constructor(
    databasePath: string,
    readonly reason: string,
  ) {
    super(`The status database ${databasePath} cannot be used: ${reason}.`, [databasePath]);
  }
}
