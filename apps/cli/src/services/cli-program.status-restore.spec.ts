import {
  copyFile,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  truncate,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  cliResultSchemaVersion,
  createStainlexCore,
  CryptoRandom,
  type IStainlexCore,
} from '@stainlex/core';
import { FakeClock } from '@stainlex/monitor/test-support';
import { SchemaStepService } from '@stainlex/status';
import type { IClosableStatusDatabase } from '@stainlex/status-runners';
import { fillFullDatabase } from '@stainlex/status/test-support/full-database';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import type { IStatusExportJsonReport } from '../interfaces/i-status-export-json-report.js';
import type { IStatusRestoreJsonReport } from '../interfaces/i-status-restore-json-report.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

/** What a restore changes on purpose: who was signed in, what servers noted of themselves, and the mark. */
const changedTables = ['change', 'lease', 'mailPause', 'publication', 'stoppedPart'];

const clock = new FakeClock(new Date('2026-12-30T09:00:00.000Z'));
let folder: string;
let core: IStainlexCore;
let openDatabases: IClosableStatusDatabase[];

/** Runs a `status` command in the folder of the test. */
async function run(...args: readonly string[]): Promise<[ExitCode, CapturingReporter]> {
  const reporter = new CapturingReporter();
  const program = new CliProgramService(
    () => core,
    reporter,
    new ExitCodeService(),
    new FakeHostProcess(),
  );
  return [await program.run(['node', 'stainlex', 'status', ...args], folder), reporter];
}

/** Restores a file of the folder over `status.sqlite`. */
function restore(file: string, ...args: readonly string[]): ReturnType<typeof run> {
  return run('restore', file, '--state', 'status.sqlite', ...args);
}

/** Opens a file of the folder as a server does; the test closes it, or its end does. */
async function openFile(name: string): Promise<IClosableStatusDatabase> {
  const database = await (await core.loadStatus()).openDatabase(join(folder, name));
  openDatabases.push(database);
  return database;
}

/** Runs one statement in a file of the folder. */
async function change(name: string, sql: string): Promise<void> {
  const database = await (await core.loadStatus()).openDatabase(join(folder, name));
  await database.writeBatch([{ sql, values: [] }]);
  database.close();
}

/** @returns every table of a file, as `status export` gives it. */
async function exportTables(name: string): Promise<IStatusExportJsonReport['tables']> {
  const [, { stdout }] = await run('export', '--state', name);
  return (JSON.parse(stdout) as IStatusExportJsonReport).tables;
}

/** Makes a status database with something in every table. */
async function makeDatabase(name: string): Promise<void> {
  await writeFile(join(folder, name), '');
  const database = await (await core.loadStatus()).openDatabase(join(folder, name));
  await new SchemaStepService(database, clock).applyPendingSteps();
  await fillFullDatabase(database);
  database.close();
}

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'status-restore-'));
  core = createStainlexCore({ clock, random: new CryptoRandom() });
  openDatabases = [];
  await makeDatabase('backup.sqlite');
});

afterEach(async () => {
  openDatabases.forEach((database) => {
    database.close();
  });
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('stainlex status restore (F50, task 1769)', () => {
  it('gives an empty folder every table and column of the backup, and leaves the backup as it was', async () => {
    const before = await readFile(join(folder, 'backup.sqlite'));

    const [exitCode, { stdout, stderr }] = await restore('backup.sqlite', '--format', 'json');

    expect([exitCode, stderr]).toEqual([ExitCode.success, '']);
    expect(JSON.parse(stdout) as IStatusRestoreJsonReport).toMatchObject({
      schemaVersion: cliResultSchemaVersion,
      databasePath: join(folder, 'status.sqlite'),
      keptPath: null,
      pageName: 'Larkmoor',
    });
    expect((await readFile(join(folder, 'backup.sqlite'))).equals(before)).toBe(true);
    expect((await readdir(folder)).sort()).toEqual(['backup.sqlite', 'status.sqlite']);

    const [original, restored] = [
      await exportTables('backup.sqlite'),
      await exportTables('status.sqlite'),
    ];
    // The lost server may have told people of them, so Home does not ask again.
    const decidedEntries = (original.emergencyEntry ?? []).map((entry) =>
      entry.state === 'takenIn' ? { ...entry, isTellingDecided: 1 } : entry,
    );
    const expected: typeof original = { ...original, emergencyEntry: decidedEntries };
    const isKept = (table: string): boolean => !changedTables.includes(table);
    expect(Object.keys(original).filter(isKept).length).toBeGreaterThan(10);
    for (const table of Object.keys(original).filter(isKept)) {
      expect(restored[table], table).toEqual(expected[table]);
    }
    expect(restored.change).toHaveLength((original.change?.length ?? 0) + 1);
    expect(restored.publication).toMatchObject([
      { restoredAt: clock.now().getTime(), takenInAt: null },
    ]);
  });

  it('signs everybody out, since a session in the backup may have been ended after it', async () => {
    await restore('backup.sqlite');

    const database = await openFile('status.sqlite');
    for (const table of ['session', 'signInAttempt']) {
      const rows = await database.readAll({ sql: `SELECT 1 FROM ${table}`, values: [] });
      expect(rows, table).toEqual([]);
    }
  });

  it('refuses to restore under a running server', async () => {
    await makeDatabase('status.sqlite');
    await change('status.sqlite', "UPDATE page SET name = 'Newer'");
    const server = await openFile('status.sqlite');

    const [exitCode, { stderr }] = await restore('backup.sqlite');

    expect(exitCode).toBe(ExitCode.failed);
    expect(stderr).toContain('Stop the server first');
    const readName = { sql: 'SELECT name FROM page', values: [] };
    await expect(server.readAll(readName)).resolves.toEqual([{ name: 'Newer' }]);
    expect((await readdir(folder)).filter((name) => name.includes('restor'))).toEqual([]);

    server.close();
    openDatabases = [];
    expect((await restore('backup.sqlite'))[0]).toBe(ExitCode.success);
  });

  it('keeps the database that was there, with its newest changes', async () => {
    await makeDatabase('status.sqlite');
    await change('status.sqlite', "UPDATE page SET name = 'Newer'");

    const [exitCode, { stdout }] = await restore('backup.sqlite');

    const keptName = 'status.sqlite.before-restore-2026-12-30T09-00-00Z';
    expect(exitCode).toBe(ExitCode.success);
    expect(stdout).toContain(keptName);
    expect(stdout).toContain('comes back from the public page with its emails switched off');
    expect(stdout).toContain('Outages since the backup come back from the public page too');
    expect((await exportTables(keptName)).page?.[0]?.name).toBe('Newer');
    expect((await exportTables('status.sqlite')).page?.[0]?.name).not.toBe('Newer');
  });

  it('takes the place of a database that is damaged', async () => {
    await writeFile(join(folder, 'status.sqlite'), 'no database at all'.repeat(500));
    await writeFile(join(folder, 'status.sqlite-wal'), 'and what was beside it');

    const [exitCode] = await restore('backup.sqlite');

    expect(exitCode).toBe(ExitCode.success);
    expect((await exportTables('status.sqlite')).page).toHaveLength(1);
    const kept = (await readdir(folder)).find((name) => name.endsWith('09-00-00Z'));
    expect(await readFile(join(folder, kept ?? ''), 'utf8')).toContain('no database at all');
  });

  it('marks the file in place, for a volume that somebody copied by hand', async () => {
    await copyFile(join(folder, 'backup.sqlite'), join(folder, 'status.sqlite'));

    expect((await restore('status.sqlite'))[0]).toBe(ExitCode.success);

    const { publication } = await exportTables('status.sqlite');
    expect(publication?.[0]?.restoredAt).toBe(clock.now().getTime());
  });

  it('takes the changes that are still beside a database copied from a volume', async () => {
    const server = await openFile('backup.sqlite');
    await server.writeBatch([{ sql: "UPDATE page SET name = 'In the log'", values: [] }]);
    for (const ending of ['', '-wal']) {
      await copyFile(
        join(folder, `backup.sqlite${ending}`),
        join(folder, `copied.sqlite${ending}`),
      );
    }

    const [exitCode, { stdout }] = await restore('copied.sqlite');

    expect(exitCode).toBe(ExitCode.success);
    expect(stdout).toContain('The page "In the log" is restored.');
  });

  it('goes on after a restore that was stopped half way', async () => {
    await makeDatabase('status.sqlite');
    await writeFile(join(folder, 'status.sqlite.restoring'), 'half a copy');
    await writeFile(join(folder, 'status.sqlite.restoring-wal'), 'and half of this');

    expect((await exportTables('status.sqlite')).page).toHaveLength(1);
    expect((await restore('backup.sqlite'))[0]).toBe(ExitCode.success);

    expect((await readdir(folder)).filter((name) => name.includes('restoring'))).toEqual([]);
  });

  it.each([
    [
      'cut off',
      async (): Promise<void> => {
        const { size } = await stat(join(folder, 'backup.sqlite'));
        await truncate(join(folder, 'backup.sqlite'), Math.floor(size / 2));
      },
      'damaged',
    ],
    [
      'no database',
      (): Promise<void> => writeFile(join(folder, 'backup.sqlite'), 'text'.repeat(900)),
      'damaged',
    ],
    [
      'empty',
      (): Promise<void> => writeFile(join(folder, 'backup.sqlite'), ''),
      'no status page in it',
    ],
    [
      'not there',
      (): Promise<void> => rm(join(folder, 'backup.sqlite')),
      'no file that can be read',
    ],
    [
      'too new',
      (): Promise<void> =>
        change('backup.sqlite', 'INSERT INTO schemaStep (version, appliedAt) VALUES (99, 1)'),
      'written by a newer stainlex',
    ],
    [
      'from another page',
      async (): Promise<void> => {
        const database = await (
          await core.loadStatus()
        ).openDatabase(join(folder, 'backup.sqlite'));
        const statements = [
          'PRAGMA defer_foreign_keys = ON',
          "UPDATE page SET id = 'another'",
          "UPDATE publication SET pageId = 'another'",
        ];
        await database.writeBatch(statements.map((sql) => ({ sql, values: [] })));
        database.close();
      },
      'of another one',
    ],
  ])('changes nothing for a backup that is %s', async (_name, spoil, reason) => {
    await makeDatabase('status.sqlite');
    const before = await exportTables('status.sqlite');
    await spoil();

    const [exitCode, { stdout, stderr }] = await restore('backup.sqlite');

    expect([exitCode, stdout]).toEqual([ExitCode.failed, '']);
    expect(stderr).toContain(reason);
    expect(stderr).toContain('backup.sqlite');
    expect(stderr).not.toContain('restoring');
    expect(await exportTables('status.sqlite')).toEqual(before);
    expect((await readdir(folder)).filter((name) => name.includes('restor'))).toEqual([]);
  });
});
