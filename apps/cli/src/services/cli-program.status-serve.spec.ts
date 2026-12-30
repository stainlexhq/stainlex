import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  cliResultSchemaVersion,
  createStainlexCore,
  CryptoRandom,
  type IStainlexCore,
  SystemClock,
} from '@stainlex/core';
import { ChangeActorKind, type IStatusStore, SchemaStepService } from '@stainlex/status';
import { FeedRecorder } from '@stainlex/status/test-support/recorded-feeds';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import type { IStatusServeJsonReport } from '../interfaces/i-status-serve-json-report.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

const smallestFile =
  'publicUrl: https://status.example.com\nadminUrl: https://admin.example.net\npublishTo: ./page\n';

/** What the database notes about the last pass. */
interface IPassRow {
  publishedRevision: number;
  revision: number;
  passStartedAt: number | null;
}

/** One command line under way. */
interface IRunningCommand {
  reporter: CapturingReporter;
  hostProcess: FakeHostProcess;
  exitCode: Promise<ExitCode>;
}

const clock = new SystemClock();
let folder: string;
let core: IStainlexCore;

/** Starts a command line in the folder of the test. */
function start(args: readonly string[], onOutput: () => void = () => undefined): IRunningCommand {
  const reporter = new CapturingReporter();
  const writeOut = reporter.writeOut.bind(reporter);
  reporter.writeOut = (text): void => {
    writeOut(text);
    onOutput();
  };
  const hostProcess = new FakeHostProcess();
  const program = new CliProgramService(() => core, reporter, new ExitCodeService(), hostProcess);
  const line = ['node', 'stainlex', 'status', ...args, '--state', 'status.sqlite'];
  return { reporter, hostProcess, exitCode: program.run(line, folder) };
}

/** Starts `status serve` on free ports, unless that for subscribers is given, and waits until its admin answers. */
async function serve(subscriberPort = 0): Promise<IRunningCommand & { port: number }> {
  const ports = ['--admin-port', '0', '--subscriber-port', String(subscriberPort)];
  const command = start(['serve', ...ports, '--format', 'json']);
  await vi.waitFor(() => expect(command.reporter.stdout).not.toBe(''), 60_000);
  const { adminPort } = JSON.parse(command.reporter.stdout) as IStatusServeJsonReport;
  return { ...command, port: adminPort };
}

/** Opens the database as a command on the host does, for as long as some work takes. */
async function withStore<T>(work: (store: IStatusStore) => Promise<T>): Promise<T> {
  const database = await (await core.loadStatus()).openDatabase(join(folder, 'status.sqlite'));
  try {
    return await work((await core.loadStatus()).statusModule.createStore(database));
  } finally {
    database.close();
  }
}

/** Makes the database unless there is one, and an empty page in it, as the set-up screen will. */
async function setUpPage(): Promise<void> {
  await writeFile(join(folder, 'status.sqlite'), '', { flag: 'a' });
  const database = await (await core.loadStatus()).openDatabase(join(folder, 'status.sqlite'));
  await new SchemaStepService(database, clock).applyPendingSteps();
  await database.writeBatch([
    {
      sql: "INSERT INTO page (id, name, timeZone, settingsJson, suppressionKey) VALUES ('acme', 'Acme', 'UTC', '{}', 'k')",
      values: [],
    },
  ]);
  database.close();
}

/** Puts a component on the page through its service. */
async function addComponent(name: string): Promise<void> {
  const { statusModule } = await core.loadStatus();
  await withStore((store) =>
    statusModule.createContentServices(store).components.create(
      {
        change: {
          id: `add ${name}`,
          pageId: 'acme',
          actor: { kind: ChangeActorKind.host, id: null },
        },
        seenRevision: null,
      },
      { name },
    ),
  );
}

/** @returns the front page as a web server over the folder would give it; empty when there is none. */
function readFrontPage(): Promise<string> {
  return readFile(join(folder, 'page', 'index.html'), 'utf8').catch(() => '');
}

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'status-serve-'));
  core = createStainlexCore({ clock, random: new CryptoRandom() });
  await writeFile(join(folder, 'status.yml'), smallestFile);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('stainlex status serve (F50, task 1748)', () => {
  it('starts with the smallest file and an empty folder, signs its owner in and publishes a change', async () => {
    const { exitCode, hostProcess, port, reporter } = await serve();
    expect(JSON.parse(reporter.stdout)).toEqual({
      schemaVersion: cliResultSchemaVersion,
      adminUrl: 'https://admin.example.net',
      adminPort: port,
    });
    const admin = `http://127.0.0.1:${String(port)}`;
    await vi.waitFor(
      async () => expect((await fetch(`${admin}/healthz`)).status).toBe(200),
      60_000,
    );

    const link = start(['sign-in-link', '--email', 'ada@example.com']);
    expect(await link.exitCode).toBe(ExitCode.success);
    const { pathname } = new URL(link.reporter.stdout.trim().split('\n').at(-1) ?? '');
    const signedIn = await fetch(`${admin}${pathname}`, {
      method: 'POST',
      redirect: 'manual',
      headers: { Origin: 'https://admin.example.net' },
    });
    expect(signedIn.status).toBe(303);
    expect(signedIn.headers.get('Set-Cookie')).toMatch(/^__Host-session=/);

    await setUpPage();
    await addComponent('Payments API');
    await vi.waitFor(async () => expect(await readFrontPage()).toContain('Payments API'), 60_000);
    hostProcess.emit('SIGTERM');
    expect(await exitCode).toBe(ExitCode.terminated);
    expect(reporter.stderr).toBe('');
  });

  it('finishes the pass before it stops on SIGTERM', async () => {
    await setUpPage();
    await addComponent('Payments API');
    // The first pass has just begun when the command says that the admin listens.
    const command = start(['serve', '--admin-port', '0'], () => {
      command.hostProcess.emit('SIGTERM');
    });

    expect(await command.exitCode).toBe(ExitCode.terminated);
    expect(command.reporter.stderr).toBe('');
    expect(await readFrontPage()).toContain('Payments API');
    await expect(readFile(join(folder, 'page', 'live.json'), 'utf8')).resolves.toContain('serial');
    const [row] = await withStore(({ reader }) =>
      reader.readAll<IPassRow>({
        sql: 'SELECT publishedRevision, revision, passStartedAt FROM publication JOIN page ON page.id = pageId',
        values: [],
      }),
    );
    expect(row).toEqual({ publishedRevision: 2, revision: 2, passStartedAt: null });
  });

  it('goes on without a part that is wrong, and prints no secret', async () => {
    const calls: string[] = [];
    const outside: Server = createServer((request, response) => {
      calls.push(request.url ?? '');
      response.writeHead(500).end();
    });
    await new Promise<void>((resolve) => {
      outside.listen(0, '127.0.0.1', resolve);
    });
    const { port: outsidePort } = outside.address() as AddressInfo;
    vi.stubEnv('F50_HEARTBEAT', `http://127.0.0.1:${String(outsidePort)}/sentinel-ping`);
    vi.stubEnv('F50_WEBHOOK', `http://127.0.0.1:${String(outsidePort)}/sentinel-slack`);
    await writeFile(
      join(folder, 'status.yml'),
      `${smallestFile}heartbeatUrl: "{{env.F50_HEARTBEAT}}"
teamAlerts: { slackWebhook: "{{env.F50_WEBHOOK}}" }
email: { smtpUrl: "{{env.F50_NOT_SET}}", from: "status@example.com" }
`,
    );
    const { exitCode, hostProcess, reporter } = await serve();
    await vi.waitFor(() => expect(calls).toContain('/sentinel-slack'), 60_000);
    hostProcess.emit('SIGTERM');
    await exitCode;
    await new Promise((resolve) => outside.close(resolve));

    expect(calls).toContain('/sentinel-ping');
    expect(reporter.stderr).toContain('F50_NOT_SET');
    expect(reporter.stderr).toContain('The heartbeat was not delivered');
    expect(`${reporter.stdout}${reporter.stderr}`).not.toContain('sentinel');
  });

  it('copies the database to the store of the backups, and keeps publishing when that store cannot be opened', async () => {
    await setUpPage();
    await writeFile(join(folder, 'status.yml'), `${smallestFile}backupTo: ./backups\n`);
    const first = await serve();
    const listBackups = (): Promise<string[]> =>
      readdir(join(folder, 'backups', 'acme')).catch(() => []);
    await vi.waitFor(async () => expect(await listBackups()).toHaveLength(1), 60_000);
    first.hostProcess.emit('SIGTERM');
    expect(await first.exitCode).toBe(ExitCode.terminated);
    expect(first.reporter.stderr).toBe('');

    vi.stubEnv('STAINLEX_STATUS_BACKUP_S3_ACCESS_KEY_ID', 'sentinel-key-id');
    await writeFile(join(folder, 'status.yml'), `${smallestFile}backupTo: s3://acme-backups\n`);
    await addComponent('Payments API');
    const second = await serve();
    await vi.waitFor(async () => expect(await readFrontPage()).toContain('Payments API'), 60_000);
    await vi.waitFor(
      () => expect(second.reporter.stderr).toContain('the part backup failed'),
      60_000,
    );
    second.hostProcess.emit('SIGTERM');
    await second.exitCode;
    expect(second.reporter.stderr).toContain('STAINLEX_STATUS_BACKUP_S3_SECRET_ACCESS_KEY');
    expect(second.reporter.stderr).not.toContain('sentinel');
  });

  it('reads the feed of the history that status.yml names, relative to its folder', async () => {
    await writeFile(
      join(folder, 'status.yml'),
      `${smallestFile}monitorHistory: ./monitor
`,
    );
    await setUpPage();
    const [feed] = new FeedRecorder().runEach(Date.now(), 'p');
    const feedFolder = join(folder, 'monitor', 'history', 'feed');
    await mkdir(feedFolder, { recursive: true });
    await writeFile(join(feedFolder, 'default.json'), JSON.stringify(feed));

    const { exitCode, hostProcess, reporter } = await serve();
    const readLocations = (): Promise<unknown[]> =>
      withStore(({ reader }) =>
        reader.readAll({ sql: 'SELECT store, location FROM feedSource', values: [] }),
      );
    await vi.waitFor(
      async () =>
        expect(await readLocations()).toEqual([{ store: './monitor', location: 'default' }]),
      60_000,
    );
    hostProcess.emit('SIGTERM');
    expect(await exitCode).toBe(ExitCode.terminated);
    expect(reporter.stderr).toBe('');
  });

  it('gives the admin its mailer and the address of the page', async () => {
    // Nothing listens on port 1, so a mail that is tried is a line in the log.
    vi.stubEnv('F50_SMTP', 'smtp://127.0.0.1:1');
    await writeFile(
      join(folder, 'status.yml'),
      `${smallestFile}signIn: { emailLink: true }
email: { smtpUrl: "{{env.F50_SMTP}}", from: "status@example.com" }
`,
    );
    await setUpPage();
    const { exitCode, hostProcess, port, reporter } = await serve();
    const link = start(['sign-in-link', '--email', 'ada@example.com']);
    await link.exitCode;
    const { pathname } = new URL(link.reporter.stdout.trim().split('\n').at(-1) ?? '');
    const post = (path: string, form = ''): Promise<Response> =>
      fetch(`http://127.0.0.1:${String(port)}${path}`, {
        method: 'POST',
        redirect: 'manual',
        headers: {
          Origin: 'https://admin.example.net',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form,
      });
    const cookie = (await post(pathname)).headers.get('Set-Cookie')?.split(';')[0] ?? '';
    const screen = await fetch(`http://127.0.0.1:${String(port)}/components`, {
      headers: { Cookie: cookie },
    });
    expect(await screen.text()).toContain('https://status.example.com');

    expect((await post('/sign-in/emailLink', 'email=ada%40example.com')).status).toBe(200);
    hostProcess.emit('SIGTERM');
    await exitCode;
    expect(reporter.stderr).toContain('A sign-in mail was not sent');
    expect(reporter.stderr).not.toContain('ada@example.com');
  });

  it('opens a second port for sign-ups with subscriberUrl and email, and mails the link', async () => {
    // Nothing listens on port 1, so a mail that is tried is a line in the log.
    vi.stubEnv('F50_SMTP', 'smtp://127.0.0.1:1');
    await writeFile(
      join(folder, 'status.yml'),
      `${smallestFile}subscriberUrl: https://status-mail.example.net
email: { smtpUrl: "{{env.F50_SMTP}}", from: "status@example.com" }
`,
    );
    await setUpPage();
    // The test email has passed, so that mail goes out at all.
    await withStore((store) =>
      store.outsideWrites.write([
        {
          sql: `INSERT INTO mailTest (channel, passedSender, passedAt)
            VALUES ('email', 'status@example.com 127.0.0.1', 1)`,
          values: [],
        },
      ]),
    );
    const { exitCode, hostProcess, port, reporter } = await serve();
    const { subscriberPort } = JSON.parse(reporter.stdout) as IStatusServeJsonReport;
    expect(subscriberPort).not.toBe(port);
    const signUpPort = `http://127.0.0.1:${String(subscriberPort)}`;
    await vi.waitFor(
      async () =>
        expect(await readFrontPage()).toContain('https://status-mail.example.net/subscribe'),
      60_000,
    );
    const answer = await fetch(`${signUpPort}/subscribe`, {
      method: 'POST',
      redirect: 'manual',
      headers: { Origin: 'https://status.example.com' },
      body: new URLSearchParams({ email: 'ada@example.com', what: 'all' }),
    });
    expect(answer.headers.get('Location')).toBe('https://status.example.com/#check-mail');
    expect((await fetch(`${signUpPort}/sign-in`)).status).toBe(404);

    await vi.waitFor(
      () => expect(reporter.stderr).toMatch(/Status\/MailPaused: emails to subscribers/),
      60_000,
    );
    hostProcess.emit('SIGTERM');
    await exitCode;
    expect(reporter.stderr).not.toContain('ada');
  });

  it('lets people leave while the login of the mail server is missing', async () => {
    vi.stubEnv('F50_SMTP', '');
    await writeFile(
      join(folder, 'status.yml'),
      `${smallestFile}subscriberUrl: https://status-mail.example.net
email: { smtpUrl: "{{env.F50_SMTP}}", from: "status@example.com" }
`,
    );
    const { exitCode, hostProcess, reporter } = await serve();
    const { subscriberPort } = JSON.parse(reporter.stdout) as IStatusServeJsonReport;
    const post = (path: string): Promise<Response> =>
      fetch(`http://127.0.0.1:${String(subscriberPort)}${path}`, {
        method: 'POST',
        headers: { Origin: 'https://status.example.com' },
        body: new URLSearchParams({ 'List-Unsubscribe': 'One-Click' }),
      });

    expect((await post('/leave/an-old-link')).status).toBe(200);
    expect((await post('/subscribe')).status).toBe(404);
    hostProcess.emit('SIGTERM');
    await exitCode;
  });

  it('goes on with the admin when the port for sign-ups is taken', async () => {
    const other = createServer();
    await new Promise<void>((resolve) => {
      other.listen(0, '0.0.0.0', resolve);
    });
    vi.stubEnv('F50_SMTP', 'smtp://127.0.0.1:1');
    await writeFile(
      join(folder, 'status.yml'),
      `${smallestFile}subscriberUrl: https://status-mail.example.net
email: { smtpUrl: "{{env.F50_SMTP}}", from: "status@example.com" }
`,
    );
    const { port: takenPort } = other.address() as AddressInfo;
    const { exitCode, hostProcess, port, reporter } = await serve(takenPort);
    expect(reporter.stdout).not.toContain('subscriberPort');
    expect(reporter.stderr).toContain('cannot be used (EADDRINUSE)');
    expect((await fetch(`http://127.0.0.1:${String(port)}/sign-in`)).status).toBe(401);
    hostProcess.emit('SIGTERM');
    expect(await exitCode).toBe(ExitCode.terminated);
    await new Promise((resolve) => other.close(resolve));
  });

  it.each([
    ['a file without publishTo', 'publicUrl: https://status.example.com\n', 'publishTo', 2],
    [
      'half a key of the store',
      smallestFile.replace('./page', 's3://acme-status'),
      'STAINLEX_STATUS_S3_SECRET_ACCESS_KEY is not set',
      1,
    ],
  ])('does not start with %s', async (_name, file, words, expectedExitCode) => {
    vi.stubEnv('STAINLEX_STATUS_S3_ACCESS_KEY_ID', 'sentinel');
    vi.stubEnv('STAINLEX_STATUS_S3_SECRET_ACCESS_KEY', '');
    await writeFile(join(folder, 'status.yml'), file);
    const { exitCode, reporter } = start(['serve', '--admin-port', '0']);

    expect(await exitCode).toBe(expectedExitCode);
    expect(reporter.stderr).toContain(words);
    expect(reporter.stderr).not.toContain('sentinel');
    expect(reporter.stdout).toBe('');
  });
});
