import { NodeSqliteStatusDatabase } from '../services/node-sqlite.status-database.js';

/**
 * A process that writes one row after another to the database file its first argument names, and tells its parent each
 * row's number once the row is committed, until it is killed.
 */
const database = await NodeSqliteStatusDatabase.open(process.argv[2] ?? '', 'create');
await database.writeBatch([
  { sql: 'CREATE TABLE written (id INTEGER PRIMARY KEY, body TEXT NOT NULL)', values: [] },
]);
for (let id = 1; ; id += 1) {
  await database.writeBatch([
    { sql: 'INSERT INTO written (id, body) VALUES (?1, ?2)', values: [id, 'x'.repeat(2_000)] },
  ]);
  await new Promise((resolve) => process.send?.(id, resolve));
}
