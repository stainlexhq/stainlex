import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

import { FakeClock } from '@stainlex/monitor/test-support';
import { schemaSteps, SchemaStepService } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildLambdaRuntime } from '../../../monitor-runners/tools/bundle-monitor-runtimes.mjs';
import { NodeSqliteStatusDatabase } from './node-sqlite.status-database.js';

/** One row of the writer fixture. */
interface IWrittenRow {
  id: number;
}

const writerEntry = fileURLToPath(
  new URL('../fixtures/status-database-writer.entry.ts', import.meta.url),
);

/** Takes the write lock of the file its argument names, says so, and keeps it until it is killed. */
const lockHolderScript = [
  "const { DatabaseSync } = require('node:sqlite');",
  'const database = new DatabaseSync(process.argv[1]);',
  "database.exec('BEGIN IMMEDIATE');",
  "process.send('locked');",
  'setInterval(() => database.isOpen, 1000);',
].join('\n');

/**
 * Runs the statements its second argument lists in one transaction, says so before the end of it, and waits to be killed.
 * With room for ten pages only, SQLite has written most of them to the disk by then.
 */
const halfUpgradeScript = [
  "const { DatabaseSync } = require('node:sqlite');",
  'const database = new DatabaseSync(process.argv[1]);',
  "database.exec('PRAGMA journal_mode = WAL; PRAGMA cache_size = 10; BEGIN IMMEDIATE');",
  'for (const sql of JSON.parse(process.argv[2])) database.exec(sql);',
  "process.send('half');",
  'setInterval(() => database.isOpen, 1000);',
].join('\n');

/** A database that `status serve` wrote before schema step 2. */
const previewDatabase = new URL(
  '../../../../test/fixtures/status/schema-1.sqlite.gz',
  import.meta.url,
);

let folder: string;
let filePath: string;
const children: ChildProcess[] = [];

/** @returns a child Node process that can send messages, killed after the test at the latest. */
function startChild(args: string[]): ChildProcess {
  const child = spawn(process.execPath, args, { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  children.push(child);
  return child;
}

/** Kills a child as `kill -9` does, and waits until it is gone. */
async function killChild(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill('SIGKILL');
  await exited;
}

/** Waits for a child's first message that passes a test; fails when the child ends before it. */
function waitForMessage(
  child: ChildProcess,
  isAwaited: (message: unknown) => boolean,
): Promise<void> {
  return new Promise((resolve, reject) => {
    child.on('message', (message) => {
      if (isAwaited(message)) resolve();
    });
    child.once('exit', (exitCode) => {
      reject(new Error(`the child ended with ${String(exitCode)} before its message`));
    });
  });
}

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'status-database-process-'));
  filePath = join(folder, 'status.sqlite');
});

afterEach(async () => {
  await Promise.all(children.splice(0).map((child) => killChild(child)));
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('NodeSqliteStatusDatabase and other processes (F50, task 1722)', () => {
  it('keeps a committed row after the process is killed', async () => {
    const writerPath = join(folder, 'writer.mjs');
    await buildLambdaRuntime(writerEntry, writerPath);
    const writer = startChild([writerPath, filePath]);
    const committedIds: number[] = [];
    writer.on('message', (id) => committedIds.push(Number(id)));
    await waitForMessage(writer, (id) => Number(id) >= 20);

    await killChild(writer);

    const database = await NodeSqliteStatusDatabase.open(filePath);
    const rows = await database.readAll<IWrittenRow>({ sql: 'SELECT id FROM written', values: [] });
    database.close();
    const keptIds = new Set(rows.map((row) => row.id));
    expect(committedIds.length).toBeGreaterThanOrEqual(20);
    expect(committedIds.filter((id) => !keptIds.has(id))).toEqual([]);
  });

  it('upgrades a database whose upgrade was killed half way as if nobody had tried', async () => {
    await writeFile(filePath, gunzipSync(await readFile(previewDatabase)));
    const statements = [
      ...(schemaSteps[1]?.statements ?? []),
      "UPDATE incident SET name = 'half', metadataJson = printf('%.*c', 200000, 'x')",
      'INSERT INTO schemaStep (version, appliedAt) VALUES (2, 0)',
    ];
    expect(statements.length).toBeGreaterThan(7);
    const child = startChild(['-e', halfUpgradeScript, filePath, JSON.stringify(statements)]);
    await waitForMessage(child, (message) => message === 'half');
    expect((await stat(`${filePath}-wal`)).size).toBeGreaterThan(0);

    await killChild(child);

    const database = await NodeSqliteStatusDatabase.open(filePath);
    const readAll = (sql: string): Promise<unknown[]> => database.readAll({ sql, values: [] });
    try {
      expect(await readAll('SELECT version FROM schemaStep')).toEqual([{ version: 1 }]);
      expect(await readAll("SELECT 1 FROM incident WHERE name = 'half'")).toEqual([]);
      const clock = new FakeClock(new Date('2026-12-31T10:00:00.000Z'));
      await new SchemaStepService(database, clock).applyPendingSteps();
      expect(await readAll('SELECT version FROM schemaStep')).toHaveLength(2);
      expect(await readAll('SELECT id FROM subscriber')).toEqual([]);
    } finally {
      database.close();
    }
  });

  it('refuses a file another server has locked', async () => {
    (await NodeSqliteStatusDatabase.open(filePath, 'create')).close();
    const lockHolder = startChild(['-e', lockHolderScript, filePath]);
    await waitForMessage(lockHolder, (message) => message === 'locked');

    await expect(NodeSqliteStatusDatabase.open(filePath)).rejects.toMatchObject({
      code: 'Status/DatabaseUnusable',
      message: expect.stringContaining('another process has locked it') as string,
    });

    await killChild(lockHolder);
    (await NodeSqliteStatusDatabase.open(filePath)).close();
  });
});
