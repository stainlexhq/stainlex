import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createStainlexCore, CryptoRandom, type IStainlexCore } from '@stainlex/core';
import { FakeClock } from '@stainlex/monitor/test-support';
import { type IStatusDatabase, SchemaStepService } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NodeGuardedFetchService } from '../../../../packages/status-runners/src/services/node-guarded-fetch.service.js';
import { FakeGuardedFetch } from '../../../../packages/status-server/src/test-support/fake-guarded-fetch.spec-support.js';
import { instatusPerson } from '../../../../packages/status-server/src/test-support/instatus-people-world.spec-support.js';
import {
  createPublicPageRule,
  type IInstatusAccount,
  instatusOrigin,
  instatusRecordedMs,
  InstatusStandIn,
  instatusStandInKey,
  readInstatusAccount,
} from '../../../../packages/status-server/src/test-support/instatus-stand-in.spec-support.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

/** Where the readers of the old page find it. */
const publicHost = 'status.example.com';

const { fetch: realFetch } = globalThis;

let clock: FakeClock;
let core: IStainlexCore;
let folder: string;
let instatus: InstatusStandIn;

/** Runs `status import` for a service. */
async function runImport(
  source: 'instatus' | 'statuspage',
  ...args: readonly string[]
): Promise<[ExitCode, CapturingReporter]> {
  const reporter = new CapturingReporter();
  const program = new CliProgramService(
    () => core,
    reporter,
    new ExitCodeService(),
    new FakeHostProcess(),
  );
  const line = ['node', 'stainlex', 'status', 'import', source, ...args];
  return [await program.run([...line, '--state', 'status.sqlite'], folder), reporter];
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

/** @returns the recorded account at a domain that nobody has, so that even a call past the fake would reach nobody. */
function readLocalAccount(): IInstatusAccount {
  const account = readInstatusAccount();
  const pages = account.pages.map((page) => ({ ...page, customDomain: publicHost }));
  return { ...account, pages };
}

beforeEach(async () => {
  clock = new FakeClock(new Date(instatusRecordedMs));
  folder = await mkdtemp(join(tmpdir(), 'status-import-instatus-'));
  core = createStainlexCore({ clock, random: new CryptoRandom() });
  await writeFile(
    join(folder, 'status.yml'),
    'publicUrl: https://status.example.com\nadminUrl: https://admin.example.net\npublishTo: ./page\n',
  );
  await writeFile(join(folder, 'status.sqlite'), '');
  await use((database) => new SchemaStepService(database, clock).applyPendingSteps());
  instatus = await InstatusStandIn.start(readLocalAccount(), () => clock.now().getTime());
  const publicPage = new FakeGuardedFetch();
  const answerPublicPage = createPublicPageRule(instatus.account);
  publicPage.rules.set(publicHost, (path) => {
    const answer = answerPublicPage(path);
    // A failure would be repeated after ten real seconds.
    return typeof answer === 'object' && answer.status === 500 ? { status: 404 } : answer;
  });
  // Waiting from one question to the next takes no time here, whoever is asked.
  vi.spyOn(NodeGuardedFetchService.prototype, 'fetch').mockImplementation((request) => {
    clock.advance(3_100);
    return publicPage.fetch(request);
  });
  instatus.onRequest = (): void => clock.advance(3_100);
  vi.stubEnv('INSTATUS_API_KEY', instatusStandInKey);
  vi.stubGlobal('fetch', (address: string, options: RequestInit) => {
    if (!address.startsWith(instatusOrigin)) throw new Error(`A call to ${address}.`);
    return realFetch(address.replace(instatusOrigin, instatus.localOrigin), options);
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await instatus.close();
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('stainlex status import instatus (F50, task 1910)', () => {
  it('has the options of the import from Statuspage, and its own words', async () => {
    const listOptions = async (source: 'instatus' | 'statuspage'): Promise<string[]> => {
      const [, { stdout }] = await runImport(source, '--help');
      return [...stdout.matchAll(/^ {2}(--[a-z-]+)/gm)].map(([, option = '']) => option);
    };
    expect(await listOptions('instatus')).toEqual(await listOptions('statuspage'));
    const [, help] = await runImport('instatus', '--help');
    // The terminal breaks the lines where it likes.
    const stdout = help.stdout.replaceAll(/\s+/g, ' ');
    expect(stdout).toContain('INSTATUS_API_KEY');
    expect(stdout).toContain('who may never have been asked');
    expect(stdout).not.toMatch(/statuspage|29 February/iu);
  }, 60_000);

  it('says what would come over, and changes nothing', async () => {
    const [exitCode, { stderr, stdout }] = await runImport('instatus', '--dry-run');
    expect(exitCode).toBe(ExitCode.success);
    expect(stderr).toContain('Reading your page at Instatus, about one question in three seconds.');
    expect(stdout).toContain('Import Larkmoor from Instatus');
    expect(stdout).toContain('2 incidents that your page does not show');
    expect(stdout + stderr).not.toMatch(/statuspage/iu);
    expect(stdout + stderr).not.toContain(instatusStandInKey);
    expect(await read('SELECT 1 FROM page')).toEqual([]);
  }, 120_000);

  it('names the service in its JSON, and changes nothing the second time', async () => {
    const [exitCode, { stdout }] = await runImport('instatus', '--format', 'json');
    expect(exitCode).toBe(ExitCode.success);
    expect(JSON.parse(stdout)).toMatchObject({
      ...{ isRecorded: true, source: 'instatus', pageName: 'Larkmoor' },
    });
    expect(stdout).not.toMatch(/statuspage/iu);
    const before = await read('SELECT revision FROM page');
    const [, again] = await runImport('instatus', '--format', 'json');
    expect(JSON.parse(again.stdout)).toMatchObject({ added: [], refreshed: [] });
    expect(await read('SELECT revision FROM page')).toEqual(before);
  }, 120_000);

  it('says while it reads that the key may not read subscribers, once, and in its JSON', async () => {
    const { setInterval: realInterval } = globalThis;
    vi.spyOn(globalThis, 'setInterval').mockImplementation(((work: () => void, everyMs: number) =>
      realInterval(work, Math.min(everyMs, 20))) as typeof setInterval);
    const [, { stderr, stdout }] = await runImport('instatus', '--dry-run', '--format', 'json');
    expect(stderr.match(/Your subscribers stay at Instatus\./gu)).toHaveLength(1);
    expect(stderr).toContain('Make a key with the role Member there and import again');
    expect(JSON.parse(stdout)).toMatchObject({ subscribers: 'refused', question: null });
    expect(stdout).not.toMatch(/"title": "0 [^"]*subscriber/u);
  }, 60_000);

  it('imports nothing before somebody has said what becomes of the people', async () => {
    instatus.account.people = [{ ...instatusPerson('ada') }];
    const [exitCode, { stdout }] = await runImport('instatus');
    expect(exitCode).toBe(ExitCode.failed);
    expect(stdout).toContain('1 person is confirmed at Instatus');
    expect(stdout).toContain('--old-subscribers keep');
    expect(await read('SELECT 1 FROM page')).toEqual([]);

    const [, { stdout: json }] = await runImport(
      ...(['instatus', '--old-subscribers', 'ask', '--format', 'json'] as const),
    );
    expect(JSON.parse(json)).not.toHaveProperty('subscribers');
    expect(
      await read("SELECT replace(address, '@example.com', '') AS id, state FROM subscriber"),
    ).toEqual([{ id: 'ada', state: 'unconfirmed' }]);
  }, 60_000);

  it('says what is wrong with the key, and never repeats it', async () => {
    vi.stubEnv('INSTATUS_API_KEY', '');
    const [unset, { stderr }] = await runImport('instatus');
    expect(unset).toBe(ExitCode.usage);
    expect(stderr).toContain('INSTATUS_API_KEY is not set');
    expect(stderr).toContain('under Developer, New key, with the role Member');
    expect(stderr).not.toContain('Statuspage');

    vi.stubEnv('INSTATUS_API_KEY', 'inst_sk_mistyped');
    const [refused, wrong] = await runImport('instatus');
    expect(refused).toBe(ExitCode.failed);
    expect(wrong.stderr).toContain('Instatus refused the API key.');
    expect(wrong.stderr + wrong.stdout).not.toContain('inst_sk_mistyped');
  }, 60_000);
});
