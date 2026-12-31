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
import { hashSubscriberAddress, type IStatusDatabase, SchemaStepService } from '@stainlex/status';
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
      'email,components,confirmed_at,consent_source,consent_text,state,channel,other_address,signed_up_at,whole_page',
      'ada@example.com,,1970-01-01T00:00:02.000Z,The form,Send me updates.,active,email,,1970-01-01T00:00:01.000Z,yes',
      "'=1+1@example.com,,1970-01-01T00:00:02.000Z,The form,Send me updates.,quarantined,email,,1970-01-01T00:00:01.000Z,yes",
      ",,1970-01-01T00:00:02.000Z,The form,Send me updates.,held,sms,'+442079460000,1970-01-01T00:00:01.000Z,yes",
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

  it('says what a list would do, imports it, and prints no address', async () => {
    const lines = [
      ...[
        'email;components;confirmed_at;consent_source;phone',
        'eve@example.com;;2025-05-01;Our form;1',
      ],
      ...['fay@example.com;;;;2', 'Ada@example.com;;2025-05-01;Our form;3', 'gil;;;;4'],
    ];
    await writeFile(join(folder, 'list.csv'), `${lines.join('\r\n')}\r\n`);
    const adaHash = await hashSubscriberAddress('k', 'ada@example.com');
    await use((database) =>
      database.writeBatch([
        { sql: "UPDATE subscriber SET addressHash = ?1 WHERE id = 'p1'", values: [adaHash] },
      ]),
    );
    const [, planned] = await run('import', 'list.csv', '--dry-run');
    expect(planned.stdout.split('\n')).toEqual([
      'Would come over:',
      '  1 gets status updates from now on.',
      '  1 is asked once by email, since nothing shows that they agreed. They get nothing else before they say yes.',
      'Would stay behind:',
      '  1 is here already, and stays as they are.',
      '  1 row cannot be taken as it is:',
      '    line 5: Its email address is not written like one.',
      'These columns are not read: phone.',
      'Nothing was changed. Run it again without --dry-run to import them.',
      '',
    ]);
    expect(await read('SELECT 1 FROM subscriber')).toHaveLength(3);

    const [exitCode, { stderr, stdout }] = await run('import', 'list.csv', '--format', 'json');
    expect([exitCode, stderr]).toEqual([ExitCode.success, '']);
    expect(JSON.parse(stdout)).toMatchObject({
      ...{ schemaVersion: cliResultSchemaVersion, isRecorded: true, problemCount: 1 },
      counts: { added: 1, asked: 1, known: 1 },
      problems: [{ line: 5 }],
    });
    expect(planned.stdout + stdout).not.toContain('@');
    expect(await read('SELECT address, state FROM subscriber ORDER BY address')).toMatchObject([
      ...[{}, {}, { state: 'active' }],
      ...[
        { address: 'eve@example.com', state: 'active' },
        { address: 'fay@example.com', state: 'unconfirmed' },
      ],
    ]);
  });

  it('imports nobody without the whole word of an owner, or without the file', async () => {
    await writeFile(join(folder, 'list.csv'), 'email\neve@example.com\n');
    const refusals = [
      [['import', 'list.csv', '--consent', 'Staff list'], 'belong together'],
      [['import', 'none.csv'], 'There is no file'],
      [
        [
          ...['import', 'list.csv', '--consent', 'Staff list', '--owner', 'ann@example.com'],
          ...['--confirmed-at', '2025-05-01'],
        ],
        'No owner of the page',
      ],
    ] as const;
    for (const [args, sentence] of refusals) {
      const [exitCode, { stderr }] = await run(...args);
      expect(exitCode).toBe(ExitCode.usage);
      expect(stderr).toContain(sentence);
    }
    expect(await read('SELECT 1 FROM subscriber')).toHaveLength(3);
  });
});
