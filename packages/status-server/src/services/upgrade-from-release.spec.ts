import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

import { FakeClock } from '@stainlex/monitor/test-support';
import { type IStatusStatement, SchemaStepService } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { NodeSqliteStatusDatabase } from '../../../status-runners/src/services/node-sqlite.status-database.js';
import { UpgradeService } from './upgrade.service.js';

/** A database that `status serve` wrote with the schema of 0.5.0 and 0.5.1; a spec of status-runners tells what is in it. */
const releasedDatabase = new URL(
  '../../../../test/fixtures/status/schema-1.sqlite.gz',
  import.meta.url,
);

const clock = new FakeClock(new Date('2026-12-31T10:00:00.000Z'));
const query = (sql: string): IStatusStatement => ({ sql, values: [] });
let folder: string;
let filePath: string;
let tablesOfRelease: string[];

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'status-upgrade-from-'));
  filePath = join(folder, 'status.sqlite');
  await writeFile(filePath, gunzipSync(await readFile(releasedDatabase)));
  const tables = await withDatabase((database) =>
    database.readAll<{ name: string }>(
      query("SELECT name FROM sqlite_master WHERE type = 'table' AND name <> 'schemaStep'"),
    ),
  );
  tablesOfRelease = tables.map(({ name }) => name);
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** Runs statements on the file as another release would, outside this one's adapter. */
async function runAsEarlier(sql: string): Promise<void> {
  const { DatabaseSync } = await import('node:sqlite');
  const earlier = new DatabaseSync(filePath);
  try {
    earlier.exec(sql);
  } finally {
    earlier.close();
  }
}

/** Writes lines with addresses into the log and deletes them; `OFF` leaves them readable in the free pages, as 0.5.0 did. */
function deleteAddresses(secureDelete: 'ON' | 'OFF'): Promise<void> {
  return runAsEarlier(`PRAGMA secure_delete = ${secureDelete};
WITH RECURSIVE number(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM number WHERE n < 6000)
INSERT INTO change (id, pageId, guard, at, actorKind, action, targetKind, detailJson)
  SELECT 'person-' || n || '@example.com', page.id, 1, n, 'token', 'create', 'component', '{}' FROM number, page;
DELETE FROM change WHERE id LIKE 'person-%'`);
}

/** Does something with the file through this release's adapter, and closes it. */
async function withDatabase<TResult>(
  use: (database: NodeSqliteStatusDatabase) => Promise<TResult>,
): Promise<TResult> {
  const database = await NodeSqliteStatusDatabase.open(filePath);
  try {
    return await use(database);
  } finally {
    database.close();
  }
}

/** Starts this release on the file. */
function upgrade(): Promise<void> {
  return withDatabase((database) =>
    new UpgradeService(new SchemaStepService(database, clock), database, (line) => {
      throw new Error(line);
    }).upgrade(),
  );
}

/** @returns whether an address that was deleted can still be read in the file. */
async function holdsAddress(): Promise<boolean> {
  return /person-\d+@/.test((await readFile(filePath)).toString('latin1'));
}

/** @returns how many free pages the file has: none after it was written anew. */
async function countFreePages(): Promise<number> {
  const [row] = await withDatabase((database) =>
    database.readAll<{ freelist_count: number }>(query('PRAGMA freelist_count')),
  );
  return row?.freelist_count ?? 0;
}

/** @returns every row of every table that 0.5.0 has, by table. */
function readContents(): Promise<Map<string, object[]>> {
  return withDatabase(async (database) => {
    const contents = new Map<string, object[]>();
    for (const table of tablesOfRelease) {
      contents.set(table, await database.readAll<object>(query(`SELECT * FROM ${table}`)));
    }
    return contents;
  });
}

/** Expects that another start does not write the file anew: what is free now stays free. */
async function expectNotClearedAgain(): Promise<void> {
  await deleteAddresses('ON');
  const freePages = await countFreePages();
  expect(freePages).toBeGreaterThan(0);
  await upgrade();
  expect(await countFreePages()).toBe(freePages);
}

/** Expects the rows from before, with the two columns that later steps give to tables of 0.5.0. */
async function expectContents(before: Map<string, object[]>): Promise<void> {
  const [publication] = before.get('publication') ?? [];
  before.set('publication', [{ leavesMissingSince: null, ...publication }]);
  const claims = before.get('componentClaim') ?? [];
  before.set(
    'componentClaim',
    claims.map((claim) => ({ ...claim, isImported: 0 })),
  );
  expect(await readContents()).toEqual(before);
  expect(before.get('incident')).not.toHaveLength(0);
}

describe('the upgrade to Core from a release (F50)', () => {
  it('keeps what a database of 0.5.0 holds, and clears it once', async () => {
    const before = await readContents();
    await deleteAddresses('OFF');
    expect(await holdsAddress()).toBe(true);

    await upgrade();

    expect(await holdsAddress()).toBe(false);
    await expectContents(before);
    await expectNotClearedAgain();
  });

  it('keeps what a database of 0.5.1 holds, and does not clear it a second time', async () => {
    const before = await readContents();
    await deleteAddresses('OFF');
    // What 0.5.1 does at its first start on a file of 0.5.0; it has the same schema.
    await runAsEarlier('VACUUM; PRAGMA user_version = 1');
    await deleteAddresses('ON');
    const freePages = await countFreePages();

    await upgrade();

    // The steps of Core take a few of them for their tables; writing the file anew would take them all.
    expect(freePages).toBeGreaterThan(100);
    expect(await countFreePages()).toBeGreaterThan(freePages / 2);
    expect(await holdsAddress()).toBe(false);
    await expectContents(before);
    await expectNotClearedAgain();
  });

  it('clears a database of an earlier build of Core once, which has every step', async () => {
    await withDatabase((database) => new SchemaStepService(database, clock).applyPendingSteps());
    const before = await readContents();
    await deleteAddresses('OFF');
    expect(await holdsAddress()).toBe(true);

    await upgrade();

    expect(await holdsAddress()).toBe(false);
    expect(await readContents()).toEqual(before);
    await expectNotClearedAgain();
  });
});
