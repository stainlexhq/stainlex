import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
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
import { fillFullDatabase, fullDatabasePageId } from '@stainlex/status/test-support/full-database';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import type { IStatusBackupJsonReport } from '../interfaces/i-status-backup-json-report.js';
import type { IStatusExportJsonReport } from '../interfaces/i-status-export-json-report.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

const statusFile =
  'publicUrl: https://status.example.com\nadminUrl: https://admin.example.net\npublishTo: ./page\nbackupTo: ./backups\n';

let folder: string;
let core: IStainlexCore;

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

beforeEach(async () => {
  const clock = new FakeClock(new Date('2026-12-29T14:05:33.900Z'));
  folder = await mkdtemp(join(tmpdir(), 'status-backup-'));
  core = createStainlexCore({ clock, random: new CryptoRandom() });
  await writeFile(join(folder, 'status.yml'), statusFile);
  await writeFile(join(folder, 'status.sqlite'), '');
  const database = await (await core.loadStatus()).openDatabase(join(folder, 'status.sqlite'));
  await new SchemaStepService(database, clock).applyPendingSteps();
  await fillFullDatabase(database);
  database.close();
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('stainlex status backup (F50, task 1769)', () => {
  it('copies every table and column to the private store, and leaves nothing beside the database', async () => {
    const [exitCode, { stdout, stderr }] = await run(
      ...['backup', '--state', 'status.sqlite', '--format', 'json'],
    );

    expect([exitCode, stderr]).toEqual([ExitCode.success, '']);
    const key = `${fullDatabasePageId}/2026-12-29T14-05-33Z.sqlite`;
    const copy = await readFile(join(folder, 'backups', key));
    expect(JSON.parse(stdout) as IStatusBackupJsonReport).toEqual({
      schemaVersion: cliResultSchemaVersion,
      ...{ storeAddress: './backups', key, madeAt: '2026-12-29T14:05:33.000Z' },
      ...{ sizeBytes: copy.byteLength, keptCount: 1, deletedCount: 0, undeletedCount: 0 },
    });
    expect((await readdir(folder)).filter((name) => name.includes('-backup-'))).toEqual([]);

    const [, original] = await run('export', '--state', 'status.sqlite');
    const [, copied] = await run('export', '--state', join('backups', key));
    const { tables, ...others } = JSON.parse(copied.stdout) as IStatusExportJsonReport;
    const known = JSON.parse(original.stdout) as IStatusExportJsonReport;
    expect(tables.incident?.length).toBeGreaterThan(0);
    // All but the leases: whoever holds one works on the database, and not on its copy.
    expect(known.tables.lease?.length).toBeGreaterThan(0);
    expect({ ...others, tables }).toEqual({ ...known, tables: { ...known.tables, lease: [] } });
  });

  it('says in words what it made', async () => {
    const [exitCode, { stdout }] = await run('backup', '--state', 'status.sqlite');

    expect(exitCode).toBe(ExitCode.success);
    expect(stdout).toBe(
      `The backup is ${fullDatabasePageId}/2026-12-29T14-05-33Z.sqlite in ./backups.\nBackups of this page in the store: 1.\n`,
    );
  });

  it('needs backupTo, and minds no other fault of the file', async () => {
    await writeFile(join(folder, 'status.yml'), statusFile.replace('backupTo: ./backups\n', ''));
    const [exitCode, { stderr }] = await run('backup', '--state', 'status.sqlite');
    expect(exitCode).not.toBe(ExitCode.success);
    expect(stderr).toContain('needs its backupTo');

    await writeFile(join(folder, 'status.yml'), 'backupTo: ./backups\nsignIn: 7\n');
    expect((await run('backup', '--state', 'status.sqlite'))[0]).toBe(ExitCode.success);
  });

  it('refuses half a key by the name of the variable, and prints no value', async () => {
    vi.stubEnv('STAINLEX_STATUS_BACKUP_S3_ACCESS_KEY_ID', 'sentinel-key-id');
    await writeFile(
      join(folder, 'status.yml'),
      statusFile.replace('./backups', 's3://larkmoor-backups'),
    );

    const [exitCode, { stdout, stderr }] = await run('backup', '--state', 'status.sqlite');

    expect(exitCode).toBe(ExitCode.failed);
    expect(stderr).toContain('STAINLEX_STATUS_BACKUP_S3_SECRET_ACCESS_KEY is not set');
    expect(`${stdout}${stderr}`).not.toContain('sentinel');
  });

  it('makes no database, and copies none that has no page yet', async () => {
    const [missing, { stderr }] = await run('backup', '--state', 'no.sqlite');
    expect(missing).toBe(ExitCode.failed);
    expect(stderr).toContain('there is no file at that path');

    await mkdir(join(folder, 'new'));
    await writeFile(join(folder, 'new', 'status.sqlite'), '');
    const database = await (
      await core.loadStatus()
    ).openDatabase(join(folder, 'new', 'status.sqlite'));
    await new SchemaStepService(database, new FakeClock(new Date(0))).applyPendingSteps();
    database.close();
    const [empty, reporter] = await run('backup', '--state', join('new', 'status.sqlite'));
    expect(empty).toBe(ExitCode.failed);
    expect(reporter.stderr).toContain('no status page in this database yet');
  });
});
