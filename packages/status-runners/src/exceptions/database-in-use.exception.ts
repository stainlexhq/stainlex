import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a database should be replaced while a server, or another command, has it open (F50, design part 3 §16.2).
 *
 * @remarks
 * Exit `1`. The database is as it was.
 */
export class DatabaseInUseException extends DomainException {
  readonly code = 'statusDatabaseInUse';

  readonly exitCode = 1;

  /** @param databasePath - the database file. */
  constructor(databasePath: string) {
    super(
      `The status database ${databasePath} is in use. Stop the server first, for example with "docker compose stop status", and run the command again. Nothing was changed.`,
    );
  }
}
