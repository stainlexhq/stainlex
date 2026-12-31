import {
  mkdir,
  mkdtemp,
  open,
  readdir,
  readFile,
  rm,
  stat,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { FakeClock } from '@stainlex/monitor/test-support';
import { createStatusModule, LeaseName, SchemaStepService } from '@stainlex/status';
import { CountingRandom } from '@stainlex/status/test-support/status-store-fixture';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { describeStatusDatabaseContract } from '@stainlex/status/test-support/status-database-contract';

import { NodeSqliteStatusDatabase } from './node-sqlite.status-database.js';

let folder: string;
const openDatabases: NodeSqliteStatusDatabase[] = [];

/** @returns the open database, which the spec closes after the test. */
async function openDatabase(filePath: string): Promise<NodeSqliteStatusDatabase> {
  const database = await NodeSqliteStatusDatabase.open(filePath, 'create');
  openDatabases.push(database);
  return database;
}

/** Writes a table of long rows, about four on a page; 200 of them give the file a middle to damage. */
async function fillDatabase(database: NodeSqliteStatusDatabase, rowCount = 200): Promise<void> {
  const rows = Array.from({ length: rowCount }, (_, id) => ({
    sql: 'INSERT INTO filler (id, body) VALUES (?1, ?2)',
    values: [id, 'x'.repeat(1_000)],
  }));
  await database.writeBatch([
    { sql: 'CREATE TABLE filler (id INTEGER PRIMARY KEY, body TEXT NOT NULL)', values: [] },
    ...rows,
  ]);
}

/** Writes 200 people with an address each, long enough that they fill many pages. */
async function fillWithAddresses(database: NodeSqliteStatusDatabase): Promise<void> {
  await database.writeBatch([
    { sql: 'CREATE TABLE person (id INTEGER PRIMARY KEY, address TEXT NOT NULL)', values: [] },
    ...Array.from({ length: 200 }, (_, id) => ({
      sql: 'INSERT INTO person (id, address) VALUES (?1, ?2)',
      values: [id, `person-${String(id)}@${'x'.repeat(200)}.example.com`],
    })),
  ]);
}

/** Deletes every fifth person, from the given one on, as 0.5.0 did, which left what it deleted readable. */
async function deleteAsBefore(filePath: string, firstId = 0): Promise<void> {
  const { DatabaseSync } = await import('node:sqlite');
  const earlier = new DatabaseSync(filePath);
  earlier.exec(`PRAGMA secure_delete = OFF; DELETE FROM person WHERE id % 5 = ${String(firstId)}`);
  earlier.close();
}

/** @returns whose address stands somewhere in the bytes of a file, by their ids. */
function findAddresses(bytes: Uint8Array): number[] {
  const text = Buffer.from(bytes).toString('latin1');
  return [...new Set([...text.matchAll(/person-(\d+)@/g)].map(([, id]) => Number(id)))];
}

/** @returns the deleted people, every fifth from the given one on, of whom the address is still there. */
function findDeleted(bytes: Uint8Array, firstId = 0): number[] {
  return findAddresses(bytes).filter((id) => id % 5 === firstId);
}

/** Overwrites ten pages in the middle of a file, its header left as it was. */
async function damageMiddle(filePath: string): Promise<void> {
  const file = await open(filePath, 'r+');
  await file.write(Buffer.alloc(40_960, 0xff), 0, 40_960, 81_920);
  await file.close();
}

/** Closes every database the test opened. */
function closeDatabases(): void {
  openDatabases.splice(0).forEach((database) => {
    database.close();
  });
}

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'status-database-'));
});

afterEach(async () => {
  closeDatabases();
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describeStatusDatabaseContract('NodeSqliteStatusDatabase', {
  openEmpty: () => openDatabase(join(folder, `status-${String(openDatabases.length)}.sqlite`)),
  openCopy: async (bytes) => {
    const copyPath = join(folder, 'copy.sqlite');
    await writeFile(copyPath, bytes);
    return openDatabase(copyPath);
  },
});

describe('NodeSqliteStatusDatabase', () => {
  it('refuses Node 24.14 with NodeTooOld', async () => {
    const filePath = join(folder, 'status.sqlite');

    await expect(
      NodeSqliteStatusDatabase.open(filePath, 'create', '24.14.1'),
    ).rejects.toMatchObject({
      code: 'Status/NodeTooOld',
      exitCode: 1,
    });

    expect(await readdir(folder)).toEqual([]);
  });

  it.each(['24.15.0', '24.22.2', '26.0.0'])('opens on Node %s', async (nodeVersion) => {
    const database = await NodeSqliteStatusDatabase.open(
      join(folder, 'a.sqlite'),
      'create',
      nodeVersion,
    );
    database.close();
  });

  it('leaves nothing of what is deleted, in the file or in a backup of it', async () => {
    const filePath = join(folder, 'status.sqlite');
    const database = await openDatabase(filePath);
    await fillWithAddresses(database);
    await database.writeBatch([{ sql: 'DELETE FROM person WHERE id % 5 = 0', values: [] }]);

    const backup = await database.backUp();
    expect(findDeleted(backup)).toEqual([]);
    expect(findAddresses(backup)).toHaveLength(160);
    closeDatabases();
    expect(findDeleted(await readFile(filePath))).toEqual([]);
  });

  it('clears what an earlier release left of deleted rows, once for each file', async () => {
    const filePath = join(folder, 'status.sqlite');
    await fillWithAddresses(await openDatabase(filePath));
    closeDatabases();
    await deleteAsBefore(filePath);
    const database = await openDatabase(filePath);
    expect(findDeleted(await database.backUp())).not.toEqual([]);

    await database.clearDeletedOnce();

    const backup = await database.backUp();
    expect(findDeleted(backup)).toEqual([]);
    closeDatabases();
    expect(findDeleted(await readFile(filePath))).toEqual([]);
    expect(findAddresses(await readFile(filePath))).toHaveLength(160);

    // The mark is in the file, so neither the next start nor a backup that is brought back writes it anew.
    const { size, mtimeMs } = await stat(filePath);
    await (await openDatabase(filePath)).clearDeletedOnce();
    closeDatabases();
    expect(await stat(filePath)).toMatchObject({ size, mtimeMs });
    const copyPath = join(folder, 'copy.sqlite');
    await writeFile(copyPath, backup);
    await deleteAsBefore(copyPath, 1);
    await (await openDatabase(copyPath)).clearDeletedOnce();
    expect(findDeleted(await readFile(copyPath), 1)).not.toEqual([]);
  });

  it('refuses a damaged file with DatabaseUnusable', async () => {
    const filePath = join(folder, 'status.sqlite');
    await fillDatabase(await openDatabase(filePath));
    closeDatabases();
    await damageMiddle(filePath);

    await expect(openDatabase(filePath)).rejects.toMatchObject({
      code: 'Status/DatabaseUnusable',
      exitCode: 1,
      message: expect.stringContaining('damaged') as string,
      reportedPaths: [filePath],
    });
  });

  it('refuses a file that is not a database with DatabaseUnusable', async () => {
    const filePath = join(folder, 'status.sqlite');
    await writeFile(filePath, 'not a database '.repeat(100));

    await expect(openDatabase(filePath)).rejects.toMatchObject({
      code: 'Status/DatabaseUnusable',
    });
  });

  it('refuses a missing file unless the caller asks for a new one, and creates nothing', async () => {
    const filePath = join(folder, 'status.sqlite');

    await expect(NodeSqliteStatusDatabase.open(filePath)).rejects.toMatchObject({
      code: 'Status/DatabaseUnusable',
      message: `The status database ${filePath} cannot be used: there is no file at that path.`,
    });

    expect(await readdir(folder)).toEqual([]);
  });

  it('opens a file that exists without being asked to create one', async () => {
    const filePath = join(folder, 'status.sqlite');
    await openDatabase(filePath);
    closeDatabases();

    openDatabases.push(await NodeSqliteStatusDatabase.open(filePath));
  });

  it('writes nothing to a file with a newer schema', async () => {
    const filePath = join(folder, 'status.sqlite');
    const database = await openDatabase(filePath);
    await database.writeBatch([
      { sql: 'CREATE TABLE schemaStep (version INTEGER PRIMARY KEY)', values: [] },
      { sql: 'INSERT INTO schemaStep (version) VALUES (99)', values: [] },
    ]);
    // Another journal mode shows that opening stops before it sets its own, which is a write.
    await database.readAll({ sql: 'PRAGMA journal_mode = DELETE', values: [] });
    closeDatabases();
    const bytesBefore = await readFile(filePath);

    await expect(openDatabase(filePath)).rejects.toMatchObject({
      code: 'Status/DatabaseUnusable',
    });

    expect((await readFile(filePath)).equals(bytesBefore)).toBe(true);
    expect(await readdir(folder)).toEqual(['status.sqlite']);
  });

  it('refuses a folder that does not exist with DatabaseUnusable', async () => {
    await expect(openDatabase(join(folder, 'absent', 'status.sqlite'))).rejects.toThrow(
      'its folder does not exist',
    );
  });

  it('refuses a copy that fails its integrity check, and leaves nothing behind', async () => {
    const filePath = join(folder, 'status.sqlite');
    await fillDatabase(await openDatabase(filePath));
    closeDatabases();
    const database = await openDatabase(filePath);
    await damageMiddle(filePath);

    await expect(database.backUp()).rejects.toMatchObject({ code: 'Status/DatabaseUnusable' });

    expect((await readdir(folder)).filter((name) => name.includes('backup'))).toEqual([]);
  });

  it('finishes a copy of many steps though a write comes between them all', async () => {
    const database = await openDatabase(join(folder, 'status.sqlite'));
    await fillDatabase(database, 4_000);
    const progress = { isCopied: false, writes: 0 };
    const copying = database.backUp().finally(() => {
      progress.isCopied = true;
    });

    // Were the copy to start again at each write, it would not end; 5,000 writes are many times what it needs.
    while (!progress.isCopied && progress.writes < 5_000) {
      await database.writeBatch([
        { sql: "UPDATE filler SET body = 'new' WHERE id = ?1", values: [progress.writes] },
      ]);
      progress.writes += 1;
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
    }

    expect(progress.isCopied).toBe(true);
    expect(progress.writes).toBeGreaterThan(0);
    await copying;
  });

  it('deletes what a killed process left of a copy, and no copy that is still being made', async () => {
    const filePath = join(folder, 'status.sqlite');
    const database = await openDatabase(filePath);
    const [left, underWay] = [`${filePath}-backup-aaaaaa`, `${filePath}-backup-bbbbbb`];
    for (const copyFolder of [left, underWay]) {
      await mkdir(copyFolder);
      await writeFile(join(copyFolder, 'copy.sqlite'), 'half');
    }
    const longAgo = new Date('2026-12-01T00:00:00Z');
    await utimes(left, longAgo, longAgo);

    await database.backUp();

    expect((await readdir(folder)).filter((name) => name.includes('-backup-'))).toEqual([
      basename(underWay),
    ]);
  });

  it('keeps a copy from before an upgrade beside the database, by its schema', async () => {
    const filePath = join(folder, 'status.sqlite');
    const database = await openDatabase(filePath);
    await new SchemaStepService(
      database,
      new FakeClock(new Date('2026-12-29T10:00:00Z')),
    ).applyPendingSteps();
    await fillDatabase(database, 10);

    const keptPath = await database.keepCopyOfSchema();
    await database.writeBatch([{ sql: 'DELETE FROM filler', values: [] }]);

    expect(keptPath).toBe(`${filePath}.schema-1`);
    const kept = await NodeSqliteStatusDatabase.open(keptPath);
    await expect(kept.readAll({ sql: 'SELECT id FROM filler', values: [] })).resolves.toHaveLength(
      10,
    );
    kept.close();
    await expect(database.keepCopyOfSchema()).resolves.toBe(keptPath);
    await expect(
      (await openDatabase(keptPath)).readAll({ sql: 'SELECT id FROM filler', values: [] }),
    ).resolves.toEqual([]);
  });

  it('copies no lease, and holds nobody up with one that was copied with the file', async () => {
    const parts = {
      clock: new FakeClock(new Date('2026-12-29T10:00:00Z')),
      random: new CountingRandom(),
    };
    const statusModule = createStatusModule(parts);
    const filePath = join(folder, 'status.sqlite');
    const database = await openDatabase(filePath);
    await new SchemaStepService(database, parts.clock).applyPendingSteps();
    const store = statusModule.createStore(database);
    const held = await store.leases.take(LeaseName.publish);

    const pieces: Uint8Array[] = [];
    await database.useCopy(async (copy) => {
      for await (const piece of copy) pieces.push(piece);
    });
    for (const [place, bytes] of [await database.backUp(), Buffer.concat(pieces)].entries()) {
      const backupPath = join(folder, `backup-${String(place)}.sqlite`);
      await writeFile(backupPath, bytes);
      const backup = await openDatabase(backupPath);
      const leases = { sql: 'SELECT id FROM lease', values: [] };
      await expect(backup.readAll(leases)).resolves.toEqual([]);
    }

    // A plain copy of the volume, on this machine or another one, has the lease in it.
    await database.readAll({ sql: 'PRAGMA wal_checkpoint(TRUNCATE)', values: [] });
    const copiedPath = join(folder, 'copied.sqlite');
    await writeFile(copiedPath, await readFile(filePath));
    const copied = await openDatabase(copiedPath);
    const known = { sql: 'SELECT holder FROM lease', values: [] };
    await expect(copied.readAll(known)).resolves.toMatchObject([{ holder: held?.holder }]);
    await expect(
      statusModule.createStore(copied).leases.take(LeaseName.publish),
    ).resolves.not.toBeNull();

    // The one it was taken in still has its holder, also for whoever opens that file a second time.
    const again = statusModule.createStore(await openDatabase(filePath));
    await expect(again.leases.take(LeaseName.publish)).resolves.toBeNull();
    if (held === null) throw new Error('The lease was free.');
    await expect(store.leases.renew(held)).resolves.toBe(true);
  });

  it('keeps the settings that make a commit survive a power cut', async () => {
    const database = await openDatabase(join(folder, 'status.sqlite'));

    const settings = await Promise.all(
      ['journal_mode', 'synchronous', 'foreign_keys'].map((name) =>
        database.readAll({ sql: `PRAGMA ${name}`, values: [] }),
      ),
    );

    // SQLite numbers `synchronous`: 2 is FULL.
    expect(settings.flat()).toEqual([
      { journal_mode: 'wal' },
      { synchronous: 2 },
      { foreign_keys: 1 },
    ]);
  });

  it.skipIf(process.platform === 'win32')('creates a file only its user can read', async () => {
    const filePath = join(folder, 'status.sqlite');
    await fillDatabase(await openDatabase(filePath));

    const files = await Promise.all([filePath, `${filePath}-wal`].map((path) => stat(path)));

    expect(files.map((file) => file.mode & 0o777)).toEqual([0o600, 0o600]);
  });
});
