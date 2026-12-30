import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createStainlexCore, CryptoRandom, type IStainlexCore, SystemClock } from '@stainlex/core';
import {
  ChangeActorKind,
  IncidentState,
  type IPublishManifest,
  type IStatusContentServices,
} from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

const statusFile =
  'publicUrl: https://status.example.com\nadminUrl: https://admin.example.net\npublishTo: ../page\nbackupTo: ../backups\n';

/** One command line under way. */
interface IRunningCommand {
  reporter: CapturingReporter;
  hostProcess: FakeHostProcess;
  exitCode: Promise<ExitCode>;
}

let folder: string;
let core: IStainlexCore;
let changeCount: number;

/** Starts a `status` command on a host, which is a folder of the test. */
function start(host: string, ...args: readonly string[]): IRunningCommand {
  const reporter = new CapturingReporter();
  const hostProcess = new FakeHostProcess();
  const program = new CliProgramService(() => core, reporter, new ExitCodeService(), hostProcess);
  const line = ['node', 'stainlex', 'status', ...args, '--state', 'status.sqlite'];
  return { reporter, hostProcess, exitCode: program.run(line, join(folder, host)) };
}

/** Runs the server of a host until something is so. */
async function serveUntil(host: string, isReached: () => Promise<boolean>): Promise<void> {
  const { exitCode, hostProcess, reporter } = start(host, 'serve', '--admin-port', '0');
  try {
    await vi.waitFor(
      async () => expect([await isReached(), host, reporter.stderr]).toEqual([true, host, '']),
      60_000,
    );
  } finally {
    // Whatever went wrong, the server must let go of its files.
    hostProcess.emit('SIGTERM');
    expect(await exitCode).toBe(ExitCode.terminated);
  }
}

/** Changes the page of a host, as a command there does. */
async function change<T>(
  host: string,
  work: (content: IStatusContentServices, request: ReturnType<typeof next>) => Promise<T>,
): Promise<T> {
  const database = await (
    await core.loadStatus()
  ).openDatabase(join(folder, host, 'status.sqlite'));
  try {
    const { statusModule } = await core.loadStatus();
    const store = statusModule.createStore(database);
    return await work(statusModule.createContentServices(store), next());
  } finally {
    database.close();
  }
}

/** @returns the request of the next change. */
function next(): Parameters<IStatusContentServices['incidents']['open']>[0] {
  changeCount += 1;
  const actor = { kind: ChangeActorKind.member, id: 'ada' };
  return {
    change: { id: `change${String(changeCount)}`, pageId: 'acmeacmeacme', actor },
    seenRevision: null,
  };
}

/** @returns whether the front page of the public store has a text. */
async function isOnPage(text: string): Promise<boolean> {
  const html = await readFile(join(folder, 'page', 'index.html'), 'utf8').catch(() => '');
  return html.includes(text);
}

/** @returns whether the new host has taken the public page back, and has found nothing left to publish. */
async function isCaughtUp(): Promise<boolean> {
  const database = await (
    await core.loadStatus()
  ).openDatabase(join(folder, 'new', 'status.sqlite'));
  try {
    const rows = await database.readAll({
      sql: `SELECT 1 FROM publication JOIN page ON page.id = pageId
  WHERE takenInAt IS NOT NULL AND publishedRevision = revision AND passStartedAt IS NULL`,
      values: [],
    });
    return rows.length === 1;
  } finally {
    database.close();
  }
}

/** What `publish.json` says is published. */
interface IPublishedNow {
  changeId: string | null;
  /** The files, but for the model, whose name has its hash in it. */
  keys: readonly string[];
}

async function readPublished(): Promise<IPublishedNow> {
  const text = await readFile(join(folder, 'page', 'publish.json'), 'utf8');
  const { adminChangeMark, files } = JSON.parse(text) as IPublishManifest;
  const keys = Object.keys(files).filter((key) => !key.startsWith('site/'));
  return { changeId: adminChangeMark, keys };
}

function listBackups(): Promise<string[]> {
  return readdir(join(folder, 'backups', 'acmeacmeacme')).catch(() => []);
}

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'status-lost-disk-'));
  core = createStainlexCore({ clock: new SystemClock(), random: new CryptoRandom() });
  changeCount = 0;
  for (const host of ['old', 'new']) {
    await mkdir(join(folder, host));
    await writeFile(join(folder, host, 'status.yml'), statusFile);
  }
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('a host whose disk is lost (F50, task 1769)', () => {
  it('gives the same page from a backup on an empty host, with what came after the backup', async () => {
    await serveUntil('old', () => Promise.resolve(true));
    await change('old', async (content, request) => {
      const page = { name: 'Acme', timeZone: 'UTC', componentNames: ['Payments API'] };
      await content.pageSettings.create(request, { ...page, suppressionKey: 'k' });
      await content.incidents.open(next(), {
        ...{ name: 'Before the backup', state: IncidentState.investigating, message: 'One.' },
      });
    });
    await serveUntil(
      'old',
      async () => (await isOnPage('Before the backup')) && (await listBackups()).length === 1,
    );
    await change('old', (content, request) =>
      content.incidents.open(request, {
        ...{ name: 'After the backup', state: IncidentState.investigating, message: 'Two.' },
      }),
    );
    await serveUntil('old', () => isOnPage('After the backup'));
    const [backup = ''] = await listBackups();
    await rm(join(folder, 'old'), { recursive: true, force: true, maxRetries: 10 });
    await cp(join(folder, 'backups', 'acmeacmeacme', backup), join(folder, 'new', 'backup.sqlite'));

    const restoring = start('new', 'restore', 'backup.sqlite');
    expect([await restoring.exitCode, restoring.reporter.stderr]).toEqual([ExitCode.success, '']);
    const byHand = start('new', 'publish');
    expect(await byHand.exitCode).toBe(ExitCode.failed);
    expect(byHand.reporter.stderr).toContain('no owner has looked at it yet');
    const before = await readPublished();

    await serveUntil('new', isCaughtUp);

    // The same files are published, once more, so that the page speaks of the restored database from now on.
    const after = await readPublished();
    expect(after.changeId).not.toBe(before.changeId);
    expect(after.keys).toEqual(before.keys);
    expect(await isOnPage('Before the backup')).toBe(true);
    expect(await isOnPage('After the backup')).toBe(true);
    const names = await change('new', async (content) =>
      (
        await content.incidents.list('acmeacmeacme', {
          states: [IncidentState.investigating],
          limit: 9,
        })
      ).map(({ name }) => name),
    );
    expect(names.sort()).toEqual(['After the backup', 'Before the backup']);
  });
});
