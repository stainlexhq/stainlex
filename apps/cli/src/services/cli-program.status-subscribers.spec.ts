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
import { type IStatusDatabase, SchemaStepService } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

const consent = JSON.stringify({ at: 1_000, text: 'Send me updates.', source: 'The form' });

let folder: string;
let core: IStainlexCore;

/** Runs `status subscribers` in the folder of the test. */
async function run(...args: readonly string[]): Promise<[ExitCode, CapturingReporter]> {
  const reporter = new CapturingReporter();
  const program = new CliProgramService(
    () => core,
    reporter,
    new ExitCodeService(),
    new FakeHostProcess(),
  );
  const line = ['node', 'stainlex', 'status', 'subscribers', ...args, '--state', 'status.sqlite'];
  return [await program.run(line, folder), reporter];
}

/** Opens the database for as long as the work takes. */
async function use<TResult>(
  work: (database: IStatusDatabase) => Promise<TResult>,
): Promise<TResult> {
  const database = await (await core.loadStatus()).openDatabase(join(folder, 'status.sqlite'));
  try {
    return await work(database);
  } finally {
    database.close();
  }
}

/** @returns the rows of a query. */
function read<TRow>(sql: string): Promise<TRow[]> {
  return use((database) => database.readAll<TRow>({ sql, values: [] }));
}

beforeEach(async () => {
  const clock = new FakeClock(new Date('2026-12-30T10:00:00.000Z'));
  folder = await mkdtemp(join(tmpdir(), 'status-subscribers-'));
  core = createStainlexCore({ clock, random: new CryptoRandom() });
  await writeFile(join(folder, 'status.sqlite'), '');
  await use(async (database) => {
    await new SchemaStepService(database, clock).applyPendingSteps();
    const people = [
      ['p1', 'email', 'ada@example.com', 'active'],
      ['p2', 'email', '=1+1@example.com', 'quarantined'],
      ['p3', 'sms', '+442079460000', 'held'],
    ];
    await database.writeBatch([
      {
        sql: `INSERT INTO page (id, name, timeZone, settingsJson, suppressionKey) VALUES ('page', 'Acme', 'UTC', '{}', 'k')`,
        values: [],
      },
      ...people.map(([id = '', channel = '', address = '', state = '']) => ({
        sql: `INSERT INTO subscriber
            (id, pageId, channel, address, addressHash, state, isWholePage, linkToken, createdAt, confirmedAt, consentJson)
          VALUES (?1, 'page', ?2, ?3, 'hash-of-' || ?1, ?4, 1, 'token-of-' || ?1, 1000, 2000, ?5)`,
        values: [id, channel, address, state, consent],
      })),
    ]);
  });
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('stainlex status subscribers (F50, task 1794)', () => {
  it('exports everybody as CSV, or as JSON, and no token and no hash', async () => {
    const [exitCode, { stderr, stdout }] = await run('export');
    expect([exitCode, stderr]).toEqual([ExitCode.success, '']);
    expect(stdout.split('\n')).toEqual([
      'email,components,confirmed_at,consent_source,consent_text,state,channel,other_address,signed_up_at',
      'ada@example.com,,1970-01-01T00:00:02.000Z,The form,Send me updates.,active,email,,1970-01-01T00:00:01.000Z',
      "'=1+1@example.com,,1970-01-01T00:00:02.000Z,The form,Send me updates.,quarantined,email,,1970-01-01T00:00:01.000Z",
      ",,1970-01-01T00:00:02.000Z,The form,Send me updates.,held,sms,'+442079460000,1970-01-01T00:00:01.000Z",
      '',
    ]);

    const [, json] = await run('export', '--format', 'json');
    expect(JSON.parse(json.stdout)).toMatchObject({
      schemaVersion: cliResultSchemaVersion,
      subscribers: [{ id: 'p1', address: 'ada@example.com' }, { id: 'p2' }, { id: 'p3' }],
    });
    expect(stdout + json.stdout).not.toMatch(/hash-of|token-of/);
    const changes = await read<{ detailJson: string }>(
      'SELECT actorKind, action, detailJson FROM change',
    );
    const line = { actorKind: 'host', action: 'export' };
    expect(changes).toMatchObject([line, line]);
    expect(changes[0]?.detailJson).toContain('"3"');
    expect(JSON.stringify(changes)).not.toMatch(/@|\+44/);
  });

  it('deletes one by the address and keeps the hash, with the id alone in the log and the output', async () => {
    const [exitCode, { stderr, stdout }] = await run('delete', 'Ada@Example.com');

    expect([exitCode, stderr]).toEqual([ExitCode.success, '']);
    expect(stdout).toBe('Deleted the subscriber p1. Only a code made from the address is left.\n');
    expect(await read('SELECT id FROM subscriber ORDER BY id')).toEqual([
      { id: 'p2' },
      { id: 'p3' },
    ]);
    expect(await read('SELECT addressHash, reason FROM suppression')).toEqual([
      { addressHash: 'hash-of-p1', reason: 'deleted' },
    ]);
    const changes = await read<{ detailJson: string }>(
      'SELECT actorKind, action, targetKind, targetId, detailJson FROM change',
    );
    expect(changes).toMatchObject([
      { actorKind: 'host', action: 'delete', targetKind: 'subscriber', targetId: 'p1' },
    ]);
    expect(changes[0]?.detailJson).not.toContain('@');
  });

  it('changes nothing with --dry-run, and takes an id', async () => {
    const [exitCode, { stdout }] = await run('delete', 'p3', '--dry-run', '--format', 'json');

    expect(exitCode).toBe(ExitCode.success);
    expect(JSON.parse(stdout)).toEqual({
      ...{ schemaVersion: cliResultSchemaVersion, isRecorded: false },
      subscribers: [{ id: 'p3', channel: 'sms', state: 'held' }],
    });
    expect(await read('SELECT 1 FROM subscriber')).toHaveLength(3);
    expect(await read('SELECT 1 FROM change')).toEqual([]);
  });

  it('says that nobody has the address, and keeps no hash of it', async () => {
    const [exitCode, { stderr }] = await run('delete', 'nobody@example.com');

    expect(exitCode).toBe(ExitCode.usage);
    expect(stderr).toContain('No subscriber has this address or id. Nothing was written.');
    expect(await read('SELECT 1 FROM suppression')).toEqual([]);
  });
});
