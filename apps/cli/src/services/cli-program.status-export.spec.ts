import { mkdtemp, rm, writeFile } from 'node:fs/promises';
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
import { fillFullDatabase } from '@stainlex/status/test-support/full-database';
import { findPrivateStrings } from '@stainlex/status/test-support/private-strings';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import type { IStatusExportJsonReport } from '../interfaces/i-status-export-json-report.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

/** A column of a table of the database. */
interface IColumnRow {
  tableName: string;
  columnName: string;
}

/** What is never exported. A new table or column must join the export or, for a secret, this list. */
const secretColumns = [
  ...['apiToken.tokenHash', 'mailTest.token', 'page.suppressionKey'],
  ...['importItem.documentJson', 'importItem.externalId', 'importItem.importId'],
  ...['importItem.kind', 'importItem.readAt', 'importItem.state', 'importedRow.writtenHash'],
  ...['rateCount.bucket', 'rateCount.count', 'rateCount.windowStart'],
  ...['session.createdAt', 'session.expiresAt', 'session.formToken', 'session.freshAt'],
  ...['session.memberId', 'session.method', 'session.tokenHash'],
  ...['signInAttempt.browserHash', 'signInAttempt.codeVerifier', 'signInAttempt.expiresAt'],
  ...['signInAttempt.memberId', 'signInAttempt.method', 'signInAttempt.nonce'],
  ...['signInAttempt.returnTo', 'signInAttempt.tokenHash', 'signInAttempt.usedAt'],
  ...['subscriber.addressHash', 'subscriber.linkToken'],
  ...['suppression.addressHash', 'suppression.at', 'suppression.reason'],
  'suppression.recordedAt',
];

let folder: string;
let core: IStainlexCore;
let columns: string[];
let marks: string[];

/** Runs `status export` in the folder of the test. */
async function run(...args: readonly string[]): Promise<[ExitCode, CapturingReporter]> {
  const reporter = new CapturingReporter();
  const program = new CliProgramService(
    () => core,
    reporter,
    new ExitCodeService(),
    new FakeHostProcess(),
  );
  const line = ['node', 'stainlex', 'status', 'export', '--state', 'status.sqlite', ...args];
  return [await program.run(line, folder), reporter];
}

beforeEach(async () => {
  const clock = new FakeClock(new Date('2026-12-29T10:00:00.000Z'));
  folder = await mkdtemp(join(tmpdir(), 'status-export-'));
  core = createStainlexCore({ clock, random: new CryptoRandom() });
  await writeFile(join(folder, 'status.sqlite'), '');
  const database = await (await core.loadStatus()).openDatabase(join(folder, 'status.sqlite'));
  try {
    await new SchemaStepService(database, clock).applyPendingSteps();
    // Every value that is not public has a mark of its own, named for its table and column.
    marks = await fillFullDatabase(database);
    const rows = await database.readAll<IColumnRow>({
      sql: `SELECT tables.name AS tableName, columns.name AS columnName
  FROM sqlite_master AS tables JOIN pragma_table_info(tables.name) AS columns
  WHERE tables.type = 'table' AND tables.name NOT LIKE 'sqlite%'`,
      values: [],
    });
    columns = rows.map(({ columnName, tableName }) => `${tableName}.${columnName}`).sort();
  } finally {
    database.close();
  }
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('stainlex status export (F50, task 1772)', () => {
  it('exports every table but holds no secret or hash', async () => {
    const [exitCode, { stdout, stderr }] = await run();
    const { schemaVersion, tables } = JSON.parse(stdout) as IStatusExportJsonReport;
    const exported = Object.entries(tables).flatMap(([table, [row = {}]]) =>
      Object.keys(row).map((column) => `${table}.${column}`),
    );

    expect([exitCode, stderr]).toEqual([ExitCode.success, '']);
    expect(schemaVersion).toBe(cliResultSchemaVersion);
    // A column that somebody adds is in neither list, and fails here until somebody decides.
    expect([...exported, ...secretColumns].sort()).toEqual(columns);

    const isSecret = (mark: string): boolean =>
      secretColumns.some((column) => mark.endsWith(`x${column.replace('.', 'x')}`));
    const textMarks = marks.filter((mark) => mark.startsWith('MarkedPrivate'));
    const found = new Set(findPrivateStrings(stdout));
    expect(textMarks.filter(isSecret).length).toBeGreaterThan(5);
    expect(textMarks.filter((mark) => found.has(mark) === isSecret(mark))).toEqual([]);
    expect(tables.page?.[0]?.settingsJson).toHaveProperty('headline', 'Larkmoor status');
  });

  it('leaves out who gets mail, and where it went, with --without-subscribers', async () => {
    const [, everything] = await run();
    const [exitCode, { stdout, stderr }] = await run('--without-subscribers');
    const { tables } = JSON.parse(stdout) as IStatusExportJsonReport;
    const { tables: allTables } = JSON.parse(everything.stdout) as IStatusExportJsonReport;

    expect([exitCode, stderr]).toEqual([ExitCode.success, '']);
    expect(findPrivateStrings(everything.stdout).join()).toContain('xsubscriberxaddress');
    expect(findPrivateStrings(stdout).join()).not.toMatch(/xsubscriber|xdelivery|SubscriberId/);
    const { delivery, subscriber, subscriberComponent, ...others } = allTables;
    expect([delivery, subscriber, subscriberComponent].map((rows) => rows?.length)).toEqual([
      1, 1, 1,
    ]);
    expect(tables).toEqual(others);
  });

  it('gives the same bytes twice', async () => {
    const [, first] = await run();
    const [, second] = await run('--format', 'json');

    expect(second.stdout).toBe(first.stdout);
  });

  it('gives the rows of a table in one order, however they were written', async () => {
    const [, first] = await run();
    const database = await (await core.loadStatus()).openDatabase(join(folder, 'status.sqlite'));
    // The change log has no reference to it, so its rows can be written again, the last one first.
    await database.writeBatch([
      { sql: 'CREATE TEMP TABLE copy AS SELECT * FROM change', values: [] },
      { sql: 'DELETE FROM change', values: [] },
      { sql: 'INSERT INTO change SELECT * FROM copy ORDER BY rowid DESC', values: [] },
      { sql: 'DROP TABLE copy', values: [] },
    ]);
    database.close();

    expect((await run())[1].stdout).toBe(first.stdout);
  });

  it('gives a damaged JSON column as text, so that nothing keeps a team from its data', async () => {
    const database = await (await core.loadStatus()).openDatabase(join(folder, 'status.sqlite'));
    await database.writeBatch([{ sql: "UPDATE incident SET metadataJson = '{half'", values: [] }]);
    database.close();
    const [exitCode, { stdout }] = await run();
    const { tables } = JSON.parse(stdout) as IStatusExportJsonReport;

    expect(exitCode).toBe(ExitCode.success);
    expect(tables.incident?.[0]?.metadataJson).toBe('{half');
  });

  it('makes no database', async () => {
    const [exitCode, { stdout, stderr }] = await run('--state', 'no.sqlite');

    expect([exitCode, stdout]).toEqual([ExitCode.failed, '']);
    expect(stderr).toContain('there is no file at that path');
  });
});
