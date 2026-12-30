import { schemaSteps } from '../constants/schema-steps.constant.js';
import { DatabaseUnusableException } from '../exceptions/database-unusable.exception.js';
import type { IStatusDatabase } from '../ports/status-database.port.js';
import { readSchemaVersion } from './read-schema-version.function.js';

/**
 * Refuses a database that a newer stainlex has upgraded (F50, design part 1 §4.1). Every adapter calls it when it opens
 * a database, before it writes anything.
 *
 * @param database - the database being opened.
 * @param databasePath - where it is, for the message.
 * @throws {DatabaseUnusableException} when its schema has a step this release does not know.
 */
export async function assertSchemaNotNewer(
  database: IStatusDatabase,
  databasePath: string,
): Promise<void> {
  const knownVersion = schemaSteps.at(-1)?.version ?? 0;
  const foundVersion = await readSchemaVersion(database);
  if (foundVersion > knownVersion) {
    throw new DatabaseUnusableException(
      databasePath,
      `it was written by a newer stainlex (its schema is ${String(foundVersion)}, and this version knows up to ${String(knownVersion)}); use that version or a newer one`,
    );
  }
}
