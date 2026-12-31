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
import { SchemaStepService } from '@stainlex/status';
import { InMemoryPublishTarget } from '@stainlex/status/test-support/in-memory-publish-target';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import type { IStatusSignInLinkJsonReport } from '../interfaces/i-status-sign-in-link-json-report.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

const adminUrl = 'https://status-admin.example.net';
const smallestFile = `publicUrl: https://status.example.com\nadminUrl: ${adminUrl}\npublishTo: ./page\n`;

/** Every provider and the mail are named, none of their secrets is set, and none could be reached. */
const wholeFile = `${smallestFile}signIn:
  google: { domain: example.com, clientId: a, clientSecret: "{{env.NO_SUCH_SECRET}}" }
  github: { organisation: acme, clientId: a, clientSecret: "{{env.NO_SUCH_SECRET}}" }
  oidc: { name: Okta, issuer: "https://okta.invalid", clientId: a, clientSecret: "{{env.NO_SUCH_SECRET}}" }
  emailLink: true
email: { smtpUrl: "{{env.NO_SUCH_SECRET}}", from: "status@example.com" }
`;

const clock = new FakeClock(new Date('2026-12-29T10:00:00.000Z'));

let folder: string;
let core: IStainlexCore;

/** Runs a command line in the folder of the test. */
async function run(...args: readonly string[]): Promise<[ExitCode, CapturingReporter]> {
  const reporter = new CapturingReporter();
  const program = new CliProgramService(
    () => core,
    reporter,
    new ExitCodeService(),
    new FakeHostProcess(),
  );
  const line = ['node', 'stainlex', 'status', 'sign-in-link', '--state', 'status.sqlite', ...args];
  return [await program.run(line, folder), reporter];
}

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'sign-in-link-'));
  core = createStainlexCore({ clock, random: new CryptoRandom() });
  // As `status serve` leaves it: an empty file is a new database.
  await writeFile(join(folder, 'status.sqlite'), '');
  const database = await (await core.loadStatus()).openDatabase(join(folder, 'status.sqlite'));
  await new SchemaStepService(database, clock).applyPendingSteps();
  database.close();
  await writeFile(join(folder, 'status.yml'), smallestFile);
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('stainlex status sign-in-link (F50, task 1747)', () => {
  it('works with every provider and mail unreachable', async () => {
    const fetch = vi.fn(() => Promise.reject(new Error('The network is down')));
    vi.stubGlobal('fetch', fetch);
    await writeFile(join(folder, 'status.yml'), wholeFile);

    const [exitCode, { stdout, stderr }] = await run('--email', 'ada@example.com');
    const address = stdout.trim().split('\n').at(-1) ?? '';

    expect([exitCode, stderr]).toEqual([ExitCode.success, '']);
    expect(address).toMatch(/^https:\/\/status-admin\.example\.net\/sign-in\/link\/[\w-]{43}$/);

    const database = await (await core.loadStatus()).openDatabase(join(folder, 'status.sqlite'));
    try {
      const handler = await (
        await (await core.loadStatus()).loadServerModule()
      ).createAdminHandler({
        store: (await core.loadStatus()).statusModule.createStore(database),
        publishTarget: new InMemoryPublishTarget(),
        guardedFetch: { fetch: () => Promise.reject(new Error('No page is looked up here.')) },
        httpRequester: { send: () => Promise.reject(new Error('Nothing is imported here.')) },
        adminUrl,
        publicUrl: null,
        generator: core.version,
        trustedProxies: 0,
        catchUpGate: { isCaughtUp: () => Promise.resolve(true) },
        reportFailure: () => undefined,
      });
      const press = new Request(address, { method: 'POST', headers: { Origin: adminUrl } });
      const answer = await handler.handle(press, '192.0.2.1');

      expect(answer.status).toBe(303);
      expect(answer.headers.get('Set-Cookie')).toMatch(/^__Host-session=[\w-]{43};/);
    } finally {
      database.close();
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('prints one document with --format json, and reads the file that --config names', async () => {
    await rm(join(folder, 'status.yml'));
    await writeFile(join(folder, 'other.yml'), smallestFile);
    const flags = ['--config', 'other.yml', '--format', 'json', '--role', 'owner'];
    const [exitCode, { stdout }] = await run('--email', 'ada@example.com', ...flags);
    const report = JSON.parse(stdout) as IStatusSignInLinkJsonReport;

    expect(exitCode).toBe(ExitCode.success);
    expect(report).toEqual({
      schemaVersion: cliResultSchemaVersion,
      address: expect.stringContaining(`${adminUrl}/sign-in/link/`) as string,
      role: 'owner',
      expiresAt: '2026-12-29T10:15:00.000Z',
    });
  });

  it.each([
    ['no address', [], '--email'],
    ['a role that is none', ['--email', 'ada@example.com', '--role', 'admin'], 'owner, editor'],
    ['text that is no address', ['--email', 'ada'], 'not an email address'],
    ['a first person who is no owner', ['--email', 'a@example.com', '--role', 'viewer'], 'owner'],
    ['a missing file', ['--email', 'a@example.com', '--config', 'no.yml'], '--config'],
  ])('refuses %s as wrong usage', async (_name, args, words) => {
    const [exitCode, { stdout, stderr }] = await run(...args);

    expect(exitCode).toBe(ExitCode.usage);
    expect(stdout).toBe('');
    expect(stderr).toContain(words);
  });

  it('says what is wrong with adminUrl, and makes no database', async () => {
    await writeFile(join(folder, 'status.yml'), 'publishTo: ./page\n');
    const [badFile, { stderr }] = await run('--email', 'ada@example.com');
    await writeFile(join(folder, 'status.yml'), smallestFile);
    const [noDatabase, reporter] = await run('--email', 'ada@example.com', '--state', 'no.sqlite');

    expect([badFile, noDatabase]).toEqual([ExitCode.usage, ExitCode.failed]);
    expect(stderr).toContain('adminUrl is missing');
    expect(reporter.stderr).toContain('there is no file at that path');
  });
});
