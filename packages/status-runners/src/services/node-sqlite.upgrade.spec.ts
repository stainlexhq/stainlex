import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

import { FakeClock } from '@stainlex/monitor/test-support';
import { type IStatusStatement, SchemaStepService } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { NodeSqliteStatusDatabase } from './node-sqlite.status-database.js';

/**
 * A database that `status serve` wrote on 2026-12-30, before schema step 2: a page set up in the browser, three people, an
 * API key, incidents, planned downtime, a change made without the admin, a feed, and the log of it all.
 */
const previewDatabase = new URL(
  '../../../../test/fixtures/status/schema-1.sqlite.gz',
  import.meta.url,
);

/** What the database has of a table or an index. */
interface ISchemaRow {
  name: string;
  sql: string;
}

const clock = new FakeClock(new Date('2026-12-31T10:00:00.000Z'));
const query = (sql: string): IStatusStatement => ({ sql, values: [] });
let folder: string;
let database: NodeSqliteStatusDatabase;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'status-upgrade-'));
  const filePath = join(folder, 'status.sqlite');
  await writeFile(filePath, gunzipSync(await readFile(previewDatabase)));
  database = await NodeSqliteStatusDatabase.open(filePath);
});

afterEach(async () => {
  database.close();
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** @returns every table and index with the text that made it, by name. */
function readSchema(source: NodeSqliteStatusDatabase): Promise<ISchemaRow[]> {
  return source.readAll<ISchemaRow>(
    query('SELECT name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY name'),
  );
}

/** @returns every row of some tables, by table. */
async function readRows(tables: readonly string[]): Promise<Map<string, object[]>> {
  const contents = new Map<string, object[]>();
  for (const table of tables) {
    contents.set(table, await database.readAll<object>(query(`SELECT rowid, * FROM ${table}`)));
  }
  return contents;
}

describe('the upgrade from Preview (F50, task 1785)', () => {
  it('upgrades a Preview database and keeps every row', async () => {
    const tables = await database.readAll<{ name: string }>(
      query("SELECT name FROM sqlite_master WHERE type = 'table' AND name <> 'schemaStep'"),
    );
    const names = tables.map(({ name }) => name);
    const before = await readRows(names);
    expect(names).toHaveLength(23);
    for (const table of ['incident', 'member', 'apiToken', 'change', 'emergencyEntry']) {
      expect(before.get(table), table).not.toHaveLength(0);
    }

    await new SchemaStepService(database, clock).applyPendingSteps();

    // The two columns that later steps give to tables of Preview.
    const [publication] = before.get('publication') ?? [];
    before.set('publication', [{ ...publication, leavesMissingSince: null }]);
    const claims = before.get('componentClaim') ?? [];
    before.set(
      'componentClaim',
      claims.map((claim) => ({ ...claim, isImported: 0 })),
    );
    expect(await readRows(names)).toEqual(before);
    expect(await database.readAll(query('SELECT version FROM schemaStep'))).toEqual([
      { version: 1 },
      { version: 2 },
      { version: 3 },
      { version: 4 },
    ]);
    expect(await database.readAll(query('PRAGMA foreign_key_check'))).toEqual([]);
    expect(await database.readAll(query('PRAGMA integrity_check'))).toEqual([
      { integrity_check: 'ok' },
    ]);
  });

  it('gives an upgraded database the schema of a new one', async () => {
    const newDatabase = await NodeSqliteStatusDatabase.open(join(folder, 'new.sqlite'), 'create');
    try {
      await new SchemaStepService(newDatabase, clock).applyPendingSteps();
      await new SchemaStepService(database, clock).applyPendingSteps();

      expect(await readSchema(database)).toEqual(await readSchema(newDatabase));
    } finally {
      newDatabase.close();
    }
  });
});
