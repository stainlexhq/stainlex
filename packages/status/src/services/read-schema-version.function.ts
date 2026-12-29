import type { ISchemaVersionRow } from '../interfaces/i-schema-version-row.js';
import type { IStatusDatabase } from '../ports/status-database.port.js';

/**
 * Reads how far a database's schema has come.
 *
 * @param database - the database to look at; nothing is written.
 * @returns the highest step applied; 0 for a database that has none, not even the table.
 */
export async function readSchemaVersion(database: IStatusDatabase): Promise<number> {
  const tables = await database.readAll({
    sql: "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'schemaStep'",
    values: [],
  });
  if (tables.length === 0) return 0;
  const rows = await database.readAll<ISchemaVersionRow>({
    sql: 'SELECT MAX(version) AS version FROM schemaStep',
    values: [],
  });
  return rows[0]?.version ?? 0;
}
