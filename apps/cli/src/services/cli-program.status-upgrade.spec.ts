import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

import { createStainlexCore, CryptoRandom, type IStainlexCore, SystemClock } from '@stainlex/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import type { IStatusExportJsonReport } from '../interfaces/i-status-export-json-report.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

type Tables = IStatusExportJsonReport['tables'];

/** A database that `status serve` wrote before schema step 2. */
const previewDatabase = new URL(
  '../../../../test/fixtures/status/schema-1.sqlite.gz',
  import.meta.url,
);

/** Tables that nothing changes while a server starts on them. */
const quietTables = ['member', 'apiToken', 'component', 'emergencyEntry', 'incidentUpdate'];

let folder: string;
let core: IStainlexCore;

/** Starts a `status` command in the folder of the test. */
function start(args: readonly string[]): [Promise<ExitCode>, CapturingReporter, FakeHostProcess] {
  const [reporter, hostProcess] = [new CapturingReporter(), new FakeHostProcess()];
  const program = new CliProgramService(() => core, reporter, new ExitCodeService(), hostProcess);
  return [program.run(['node', 'stainlex', 'status', ...args], folder), reporter, hostProcess];
}

/** Runs one that ends by itself. */
async function run(...args: readonly string[]): Promise<CapturingReporter> {
  const [exitCode, reporter] = start(args);
  expect([await exitCode, reporter.stderr]).toEqual([ExitCode.success, '']);
  return reporter;
}

/** Serves the page until its front page says something, and stops the server. */
async function serveUntil(words: string): Promise<void> {
  const args = ['serve', '--admin-port', '0', '--state', 'status.sqlite'];
  const [exitCode, reporter, hostProcess] = start(args);
  await vi.waitFor(async () => {
    expect(await readFile(join(folder, 'page', 'index.html'), 'utf8')).toContain(words);
  }, 60_000);
  hostProcess.emit('SIGTERM');
  expect([await exitCode, reporter.stderr]).toEqual([ExitCode.terminated, '']);
}

/** @returns every table of a file, as `status export` gives it. */
async function exportTables(name = 'status.sqlite'): Promise<Tables> {
  const { stdout } = await run('export', '--state', name);
  return (JSON.parse(stdout) as IStatusExportJsonReport).tables;
}

/** Reads one file as it is, whatever its schema. */
async function readRows(name: string, sql: string): Promise<unknown[]> {
  const database = await (await core.loadStatus()).openDatabase(join(folder, name));
  try {
    return await database.readAll({ sql, values: [] });
  } finally {
    database.close();
  }
}

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'status-upgrade-'));
  core = createStainlexCore({ clock: new SystemClock(), random: new CryptoRandom() });
  await writeFile(join(folder, 'preview.sqlite'), gunzipSync(await readFile(previewDatabase)));
  await writeFile(
    join(folder, 'status.yml'),
    'publicUrl: https://status.example.com\nadminUrl: https://admin.example.net\npublishTo: ./page\n',
  );
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('a page of Preview under this version (F50, task 1785)', () => {
  it('serves it, and keeps a copy that the version before can open', async () => {
    await writeFile(join(folder, 'status.sqlite'), await readFile(join(folder, 'preview.sqlite')));
    const rowsOf = async (name: string): Promise<unknown[][]> =>
      Promise.all(quietTables.map((table) => readRows(name, `SELECT * FROM ${table} ORDER BY 1`)));

    await serveUntil('Webhooks arrive late');

    expect((await exportTables()).schemaStep).toMatchObject([
      { version: 1 },
      { version: 2 },
      { version: 3 },
      { version: 4 },
    ]);
    expect(await rowsOf('status.sqlite')).toEqual(await rowsOf('preview.sqlite'));
    expect(await readdir(folder)).toContain('status.sqlite.schema-1');
    expect(await readRows('status.sqlite.schema-1', 'SELECT version FROM schemaStep')).toEqual([
      { version: 1 },
    ]);
    expect(await rowsOf('status.sqlite.schema-1')).toEqual(await rowsOf('preview.sqlite'));
  });

  it('restores a backup of Preview, and goes on with it', async () => {
    await run('restore', 'preview.sqlite', '--state', 'status.sqlite');

    const tables = await exportTables();
    expect(tables.schemaStep).toMatchObject([
      { version: 1 },
      { version: 2 },
      { version: 3 },
      { version: 4 },
    ]);
    expect(tables.incident).toHaveLength(4);
    expect(tables.subscriber).toEqual([]);
    expect(await readRows('preview.sqlite', 'SELECT version FROM schemaStep')).toEqual([
      { version: 1 },
    ]);
    await serveUntil('Webhooks arrive late');
  });
});
