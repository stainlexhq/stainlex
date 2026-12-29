import { DomainException } from '@stainlex/diagnostics';

/** Raised when nothing can be found out about the disk of the status database (F50, design part 3 §16.1). */
export class DiskUnreadableException extends DomainException {
  readonly code = 'diskUnreadable';

  readonly exitCode = 1;

  /**
   * @param folder - the folder of the database.
   * @param reason - the system's own code, such as `ENOENT`.
   */
  constructor(folder: string, reason: string) {
    super(`The disk of the folder ${folder} could not be looked at (${reason}).`);
  }
}
