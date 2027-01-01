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
import { InMemoryPublishTarget } from '@stainlex/status/test-support/in-memory-publish-target';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createPeople } from '../../../../packages/status-server/src/test-support/import-world.spec-support.js';
import { readWords } from '../../../../packages/status-server/src/test-support/sent-page.spec-support.js';
import {
  type IStandInAccount,
  readRecordedAccount,
  standInKey,
  statuspageOrigin,
  StatuspageStandIn,
} from '../../../../packages/status-server/src/test-support/statuspage-stand-in.spec-support.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

const adminUrl = 'https://admin.example.net';
const { fetch: realFetch } = globalThis;

let clock: FakeClock;
let core: IStainlexCore;
let folder: string;
let hostProcess: FakeHostProcess;
let statuspage: StatuspageStandIn;

/** Runs a `status` command in the folder of the test. */
async function run(...args: readonly string[]): Promise<[ExitCode, CapturingReporter]> {
  const reporter = new CapturingReporter();
  hostProcess = new FakeHostProcess();
  const program = new CliProgramService(() => core, reporter, new ExitCodeService(), hostProcess);
  const line = ['node', 'stainlex', 'status', ...args, '--state', 'status.sqlite'];
  return [await program.run(line, folder), reporter];
}

/** Runs `status import statuspage`. */
function runImport(...args: readonly string[]): Promise<[ExitCode, CapturingReporter]> {
  return run('import', 'statuspage', ...args);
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

/** Puts another account behind the address of Statuspage. No call leaves this machine. */
async function openAccount(fields: Partial<IStandInAccount> = {}): Promise<void> {
  statuspage = await StatuspageStandIn.start({ ...readRecordedAccount(), ...fields });
  // Waiting from one question to the next takes no time here.
  statuspage.onRequest = (): void => clock.advance(1_100);
}

/** Opens the screen of the import over the same database, as an owner. @returns what a person reads on it. */
async function readScreen(): Promise<string> {
  const [, { stdout }] = await run('sign-in-link', '--email', 'ada@example.com');
  const link = stdout.trim().split('\n').at(-1) ?? '';
  const status = await core.loadStatus();
  const serverModule = await status.loadServerModule();
  return use(async (database) => {
    const handler = await serverModule.createAdminHandler({
      store: status.statusModule.createStore(database),
      publishTarget: new InMemoryPublishTarget(),
      guardedFetch: { fetch: () => Promise.reject(new Error('No page is looked up here.')) },
      httpRequester: statuspage,
      ...{ adminUrl, publicUrl: null, generator: core.version, trustedProxies: 0 },
      catchUpGate: { isCaughtUp: () => Promise.resolve(true) },
      reportFailure: () => undefined,
    });
    const press = new Request(link, { method: 'POST', headers: { Origin: adminUrl } });
    const signedIn = await handler.handle(press, '192.0.2.1');
    const Cookie = signedIn.headers.get('Set-Cookie')?.split(';')[0] ?? '';
    const request = new Request(`${adminUrl}/import`, { headers: { Cookie } });
    return readWords(await (await handler.handle(request, '192.0.2.1')).text());
  });
}

/** @returns the headings and the sentences of a report, without the signs between them. */
function toSentences(report: string): readonly string[] {
  return report
    .split('\n')
    .flatMap((line) =>
      line
        .trim()
        .replace(/[.:]$/, '')
        .split(/\. |\) | \(/),
    )
    .map((sentence) => sentence.replace(/[.)]+$/, ''))
    .filter((sentence) => sentence !== '');
}

beforeEach(async () => {
  clock = new FakeClock(new Date('2026-12-31T09:00:00.000Z'));
  folder = await mkdtemp(join(tmpdir(), 'status-import-'));
  core = createStainlexCore({ clock, random: new CryptoRandom() });
  await writeFile(
    join(folder, 'status.yml'),
    `publicUrl: https://status.example.com\nadminUrl: ${adminUrl}\npublishTo: ./page\n`,
  );
  await writeFile(join(folder, 'status.sqlite'), '');
  await use((database) => new SchemaStepService(database, clock).applyPendingSteps());
  await openAccount();
  vi.stubEnv('STATUSPAGE_API_KEY', standInKey);
  vi.stubGlobal('fetch', (address: string, options: RequestInit) =>
    realFetch(address.replace(statuspageOrigin, statuspage.localOrigin), options),
  );
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await statuspage.close();
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('stainlex status import statuspage (F50, task 1808)', () => {
  it('says word for word what it said before (task 1906)', async () => {
    const [, { stdout: help }] = await run('import', 'statuspage', '--help');
    expect(help).toMatchSnapshot('help');
    await statuspage.close();
    await openAccount({ active: createPeople(2, { created_at: '2023-05-01T10:00:00Z' }) });
    const [, asked] = await runImport();
    expect(asked.stdout + asked.stderr).toMatchSnapshot('question');
    const [, dry] = await runImport('--dry-run', '--format', 'json');
    expect(dry.stdout).toMatchSnapshot('dry run as JSON');
    const [, done] = await runImport('--old-subscribers', 'ask', '--format', 'json');
    expect(done.stdout).toMatchSnapshot('result as JSON');
    const [, missing] = await runImport('--page', 'zzzzzzzzzzzz');
    expect(missing.stderr).toMatchSnapshot('missing page');
    vi.stubEnv('STATUSPAGE_API_KEY', '');
    const [, unset] = await runImport();
    expect(unset.stderr).toMatchSnapshot('no key');
  }, 120_000);

  it('prints the same report as the screen', async () => {
    const [exitCode, { stdout }] = await runImport('--dry-run');
    expect(exitCode).toBe(ExitCode.success);
    const [report = ''] = stdout.split('Nothing was changed.');
    const preview = await readScreen();
    const missing = toSentences(report).filter((sentence) => !preview.includes(sentence));
    expect(missing).toEqual([]);
    expect(toSentences(report).length).toBeGreaterThan(40);
    expect(await read('SELECT 1 FROM page')).toEqual([]);

    const [, { stdout: done }] = await runImport();
    const result = await readScreen();
    expect(toSentences(done).filter((sentence) => !result.includes(sentence))).toEqual([]);
  }, 120_000);

  it('imports in one command, reads nothing twice after a dry run, and changes nothing again', async () => {
    await runImport('--dry-run');
    const { length: askedFirst } = statuspage.paths;
    const [exitCode, { stderr, stdout }] = await runImport();

    expect(exitCode).toBe(ExitCode.success);
    expect(stdout).toContain('Larkmoor is imported.');
    expect(statuspage.paths.slice(askedFirst).every((path) => path.startsWith('/pages?'))).toBe(
      true,
    );
    expect(await read('SELECT name FROM page')).toEqual([{ name: 'Larkmoor' }]);
    expect(await read('SELECT 1 FROM component')).toHaveLength(7);
    expect(stdout + stderr).not.toContain(standInKey);

    const [before] = await read<{ revision: number }>('SELECT revision FROM page');
    const [, again] = await runImport('--format', 'json');
    expect(JSON.parse(again.stdout)).toMatchObject({
      ...{ schemaVersion: cliResultSchemaVersion, isRecorded: true, pageName: 'Larkmoor' },
      question: null,
    });
    expect(again.stdout).not.toMatch(/"release"|"R[2-5]"/);
    expect(await read('SELECT revision FROM page')).toEqual([before]);
  }, 120_000);

  it('says which pages there are when the account has several, and takes --page', async () => {
    const { page } = readRecordedAccount();
    await statuspage.close();
    const otherPages = [
      { ...page, id: 'secondpage01', name: 'Second', subdomain: 'two' },
      { ...page, id: '../../index.html', name: 'Third', subdomain: 'three' },
    ];
    await openAccount({ otherPages });
    const [exitCode, { stderr }] = await runImport('--dry-run');
    expect(exitCode).toBe(ExitCode.usage);
    expect(stderr).toContain(`--page ${page.id}  Larkmoor, https://larkmoor.statuspage.io`);

    expect(stderr).toContain('--page secondpage01');
    expect(stderr).not.toContain('index.html');

    const [refusedExitCode, refused] = await runImport('--page', '../../index.html');
    expect(refusedExitCode).toBe(ExitCode.failed);
    expect(refused.stderr).toContain('The id of this page at Statuspage cannot be used here.');
    expect(refused.stderr).not.toContain('index.html');

    const [namedExitCode] = await runImport('--dry-run', '--page', page.id);
    expect(namedExitCode).toBe(ExitCode.success);
  }, 60_000);

  it('imports nothing before the one question is answered', async () => {
    await statuspage.close();
    await openAccount({ active: createPeople(2, { created_at: '2023-05-01T10:00:00Z' }) });
    const [exitCode, { stdout }] = await runImport();
    expect(exitCode).toBe(ExitCode.failed);
    expect(stdout).toContain('2 people were added before 29 February 2024');
    expect(stdout).toContain('--old-subscribers keep');
    expect(await read('SELECT 1 FROM page')).toEqual([]);

    const [answered] = await runImport('--old-subscribers', 'ask');
    expect(answered).toBe(ExitCode.success);
    expect(await read("SELECT 1 FROM subscriber WHERE state = 'unconfirmed'")).toHaveLength(2);
  }, 60_000);

  it('says what is wrong with the key, and never repeats it', async () => {
    vi.stubEnv('STATUSPAGE_API_KEY', '');
    const [exitCode, { stderr }] = await runImport();
    expect(exitCode).toBe(ExitCode.usage);
    expect(stderr).toContain('STATUSPAGE_API_KEY is not set');

    vi.stubEnv('STATUSPAGE_API_KEY', 'mistypedKey');
    const [refused, wrong] = await runImport();
    expect(refused).toBe(ExitCode.failed);
    expect(wrong.stderr).toContain('Statuspage refused the API key.');
    expect(wrong.stderr + wrong.stdout).not.toContain('mistypedKey');
  }, 60_000);

  it('sends no key of Instatus to Statuspage', async () => {
    vi.stubEnv('STATUSPAGE_API_KEY', 'inst_sk_invented');
    const [exitCode, { stderr }] = await runImport();
    expect(exitCode).toBe(ExitCode.usage);
    expect(stderr).toContain(
      'STATUSPAGE_API_KEY holds a key of Instatus, so it was not sent to Statuspage.',
    );
    expect(stderr).not.toContain('inst_sk_invented');
    expect(statuspage.paths).toEqual([]);
  }, 60_000);

  it('goes on where it was stopped', async () => {
    let isStopped = false;
    const advance = statuspage.onRequest;
    statuspage.onRequest = (path): void => {
      advance(path);
      if (!isStopped && path.includes('/incidents?')) {
        isStopped = true;
        hostProcess.emit('SIGINT');
      }
    };
    const [, { stderr }] = await runImport();
    expect(stderr).toContain('run the same command again, and it goes on from there');
    const { length: askedFirst } = statuspage.paths;

    const [exitCode] = await runImport();
    expect(exitCode).toBe(ExitCode.success);
    const again = statuspage.paths.slice(askedFirst);
    expect(again.filter((path) => path.includes('/components?'))).toEqual([]);
  }, 60_000);
});
