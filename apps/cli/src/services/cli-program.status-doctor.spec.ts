import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  cliResultSchemaVersion,
  createStainlexCore,
  CryptoRandom,
  type IDoctorFinding,
  type IStainlexCore,
  SystemClock,
} from '@stainlex/core';
import { resolvePublishHeaders, SchemaStepService } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import type { IStatusDoctorJsonReport } from '../interfaces/i-status-doctor-json-report.js';
import type { IStatusServeJsonReport } from '../interfaces/i-status-serve-json-report.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

const clock = new SystemClock();

const ownerKey = 'sentinel-key-of-the-owner';

let folder: string;
let core: IStainlexCore;
/** The web server over the page's folder. */
let site: Server;
/** The proxy in front of the admin, and the port behind it; `null` while no server runs. */
let proxy: Server;
let adminPort: number | null;

function toOrigin(server: Server): string {
  return `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
}

/** Runs a command line in the folder of the test. */
function start(args: readonly string[]): [Promise<ExitCode>, CapturingReporter, FakeHostProcess] {
  const reporter = new CapturingReporter();
  const hostProcess = new FakeHostProcess();
  const program = new CliProgramService(() => core, reporter, new ExitCodeService(), hostProcess);
  const line = ['node', 'stainlex', 'status', ...args, '--state', 'status.sqlite'];
  return [program.run(line, folder), reporter, hostProcess];
}

/** Names the port of the server itself. While none runs it is the proxy's, so that no other program of the machine answers. */
function ownPort(): string[] {
  const { port } = proxy.address() as AddressInfo;
  return ['--admin-port', String(adminPort ?? port)];
}

/** Runs the doctor and reads its JSON document. */
async function examine(): Promise<[ExitCode, IStatusDoctorJsonReport]> {
  const [exitCode, reporter] = start(['doctor', ...ownPort(), '--format', 'json']);
  const code = await exitCode;
  expect(reporter.stderr).toBe('');
  return [code, JSON.parse(reporter.stdout) as IStatusDoctorJsonReport];
}

function listFindings({ checks }: IStatusDoctorJsonReport): IDoctorFinding[] {
  return checks.flatMap(({ findings }) => findings);
}

/** Writes `status.yml` with more settings than it needs. */
async function configure(more = 'trustedProxies: 1\n'): Promise<void> {
  const text = `publicUrl: ${toOrigin(site)}\nadminUrl: ${toOrigin(proxy).replace('127.0.0.1', 'localhost')}\npublishTo: ./page\n${more}`;
  await writeFile(join(folder, 'status.yml'), text);
}

/** Makes the database, with a page, an owner and the owner's key. */
async function setUpPage(): Promise<void> {
  await writeFile(join(folder, 'status.sqlite'), '');
  const database = await (await core.loadStatus()).openDatabase(join(folder, 'status.sqlite'));
  await new SchemaStepService(database, clock).applyPendingSteps();
  const nowMs = clock.now().getTime();
  await database.writeBatch([
    {
      sql: "INSERT INTO page (id, name, timeZone, settingsJson, suppressionKey) VALUES ('acme', 'Acme', 'UTC', '{}', 'k')",
      values: [],
    },
    {
      sql: "INSERT INTO member (id, name, email, role, createdAt) VALUES ('ada', 'Ada', 'ada@example.com', 'owner', ?1)",
      values: [nowMs],
    },
    {
      sql: `INSERT INTO apiToken (id, name, tokenHash, scope, createdBy, createdAt, expiresAt)
  VALUES ('key', 'key', ?1, 'admin', 'ada', ?2, ?3)`,
      values: [
        ...[createHash('sha256').update(ownerKey).digest('hex'), nowMs],
        nowMs + 24 * 60 * 60_000,
      ],
    },
  ]);
  database.close();
}

/** Starts the server, and waits until it has done its work once. */
async function serve(): Promise<() => Promise<void>> {
  const [exitCode, reporter, hostProcess] = start([
    ...['serve', '--admin-port', '0', '--format', 'json'],
  ]);
  await vi.waitFor(() => expect(reporter.stdout).not.toBe(''), 60_000);
  adminPort = (JSON.parse(reporter.stdout) as IStatusServeJsonReport).adminPort;
  await vi.waitFor(
    async () => expect((await fetch(`${toOrigin(proxy)}/healthz`)).status).toBe(200),
    60_000,
  );
  return async () => {
    adminPort = null;
    hostProcess.emit('SIGTERM');
    await exitCode;
  };
}

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'status-doctor-'));
  core = createStainlexCore({ clock, random: new CryptoRandom() });
  adminPort = null;
  site = createServer((request, response) => {
    const key = (request.url ?? '').slice(1);
    const path = join(folder, 'page', key);
    void readFile(path)
      .catch(() => readFile(join(path, 'index.html')))
      .catch(() => null)
      .then((body) => {
        const { cacheControl, contentType } = resolvePublishHeaders(key);
        response
          .writeHead(body === null ? 404 : 200, {
            ...{ 'Content-Type': contentType, 'Cache-Control': cacheControl },
            'Access-Control-Allow-Origin': '*',
          })
          .end(body ?? '');
      });
  });
  proxy = createServer((request, response) => {
    if (adminPort === null) {
      response.writeHead(502).end();
      return;
    }
    const headers = { Authorization: request.headers.authorization ?? '' };
    void fetch(`http://127.0.0.1:${String(adminPort)}${request.url ?? ''}`, {
      headers: { ...headers, 'X-Forwarded-For': '192.0.2.1' },
    }).then(async (answer) => {
      response.writeHead(answer.status).end(await answer.text());
    });
  });
  for (const server of [site, proxy]) {
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });
  }
  await configure();
});

afterEach(async () => {
  vi.unstubAllEnvs();
  for (const server of [site, proxy]) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('stainlex status doctor (F50, task 1774)', () => {
  it('has only advice for a page that works, the same on the host and from the running server', async () => {
    await setUpPage();
    const stop = await serve();
    const [exitCode, report] = await examine();
    const answer = await fetch(`${toOrigin(proxy)}/v1/pages/acme/doctor`, {
      headers: { Authorization: `Bearer ${ownerKey}` },
    });
    const served = (await answer.json()) as IStatusDoctorJsonReport;
    const [drill, drillReporter] = start(['publish', '--without-admin', '--drill']);
    expect([await drill, drillReporter.stderr]).toEqual([ExitCode.success, '']);
    const [, rehearsed] = await examine();
    await stop();

    expect(listFindings(report)).toMatchObject([
      { code: 'Status/BackupMissing', severity: 'warning' },
      { code: 'Status/DrillDue', severity: 'note' },
    ]);
    expect(listFindings(rehearsed)).toMatchObject([{ code: 'Status/BackupMissing' }]);
    expect([exitCode, report.isFailing]).toEqual([ExitCode.success, false]);
    expect(report.schemaVersion).toBe(cliResultSchemaVersion);
    expect(answer.status).toBe(200);
    expect(served.checks.map(({ name, findings }) => [name, findings.length])).toEqual(
      report.checks.map(({ name, findings }) => [name, findings.length]),
    );
  });

  it('works when the server is down, says so and exits with 1', async () => {
    await setUpPage();
    await (
      await serve()
    )();
    const [exitCode, reporter] = start(['doctor', ...ownPort()]);

    expect(await exitCode).toBe(ExitCode.failed);
    expect(reporter.stderr).toBe('');
    expect(reporter.stdout).toContain('ok       The database\n');
    expect(reporter.stdout).toMatch(
      /error {4}The admin and its sign-in page\n {9}The server does not run.*It last looked after the page at .* UTC.*\(Status\/AdminUnreachable\)\n {9}Next: Start the server/,
    );
    expect(reporter.stdout).toMatch(/\n\d+ checks: 1 error, 1 warning, 1 note\.\n$/);
  });

  it('works before the first start, and leaves nothing behind', async () => {
    const [exitCode, report] = await examine();

    expect(exitCode).toBe(ExitCode.failed);
    expect(listFindings(report).map(({ code }) => code)).toEqual([
      'Status/DatabaseUnusable',
      'Status/CheckNotMade',
      'Status/AdminUnreachable',
      'Status/BackupMissing',
      'Status/CheckNotMade',
      'Status/CheckNotMade',
      'Status/CheckNotMade',
    ]);
    await expect(readFile(join(folder, 'status.sqlite'))).rejects.toThrow('ENOENT');
    // Every finding has one next step.
    expect(listFindings(report).filter(({ nextStep }) => nextStep === '')).toEqual([]);
  });

  it('prints no secret, whatever is wrong', async () => {
    vi.stubEnv('F50_WEBHOOK', 'https://hooks.example.com/sentinel-slack');
    vi.stubEnv('F50_HEARTBEAT', 'https://ping.example.com/sentinel-ping');
    await configure(`heartbeatUrl: "{{env.F50_HEARTBEAT}}"
teamAlerts: { slackWebhook: "{{env.F50_WEBHOOK}}" }
email: { smtpUrl: "smtp://ada:sentinel-literal@mail.example.com", from: "status@example.com" }
`);
    const [exitCode, reporter] = start(['doctor', ...ownPort()]);

    expect(await exitCode).toBe(ExitCode.failed);
    expect(reporter.stdout).toContain('Status/LiteralSecret');
    expect(`${reporter.stdout}${reporter.stderr}`).not.toContain('sentinel');
  });

  it('needs a status.yml that can be read', async () => {
    await rm(join(folder, 'status.yml'));
    const [exitCode, reporter] = start(['doctor', ...ownPort()]);

    expect(await exitCode).toBe(ExitCode.usage);
    expect(reporter.stderr).toContain('status.yml');
  });
});
