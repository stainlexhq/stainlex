import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import type { IStatusErrorJsonReport } from '../interfaces/i-status-error-json-report.js';
import { sentinelKey, ServedPage } from './status-admin.spec-support.js';

let page: ServedPage;

/** Runs a command that must fail, and reads what its JSON document says of the error. */
async function readError(...args: readonly string[]): Promise<IStatusErrorJsonReport['error']> {
  const { stdout } = await page.run([...args, '--format', 'json']);
  return (JSON.parse(stdout) as IStatusErrorJsonReport).error;
}

/** Waits until the server has published the page. */
async function waitForPage(): Promise<void> {
  await vi.waitFor(async () => {
    expect((await page.readFolder('page')).has('live.json')).toBe(true);
  }, 60_000);
}

beforeEach(async () => {
  page = await ServedPage.open();
});

afterEach(async () => {
  await page.close();
});

describe('an admin that does not answer (F50, task 1762)', () => {
  it('prints the same command with --without-admin when the admin does not answer', async () => {
    await waitForPage();
    await page.stop();
    const title = "It's down";
    const { exitCode, stderr, stdout } = await page.run([
      ...['incident', 'open', title, '--component', 'payments-api=major'],
      ...['--message', 'A $5 "fee"', '--tell', 'none', '--admin', page.adminAddress],
    ]);
    expect([exitCode, stdout]).toEqual([ExitCode.failed, '']);
    const [first, ...lines] = stderr.split('\n');
    expect(first).toContain(`error: The admin at ${page.adminAddress} does not answer: `);
    expect(first).toMatch(
      /Nothing was changed\. To make the change without the admin, with the key of the page's store, run:$/,
    );
    expect(lines).toEqual([
      'In a Unix shell:',
      String.raw`  stainlex status incident open 'It'\''s down' --component payments-api=major --message 'A $5 "fee"' --without-admin`,
      'In PowerShell:',
      `  stainlex status incident open 'It''s down' --component payments-api=major --message 'A $5 "fee"' --without-admin`,
      String.raw`In Windows PowerShell 5.1, put a \ before each ".`,
      '',
    ]);
    expect(page.seen).toHaveLength(3);
    const line = 'stainlex status incident resolve --format json --without-admin';
    expect(await readError('incident', 'resolve')).toMatchObject({
      ...{ code: 'Status/AdminUnreachable', exitCode: 1 },
      commandLines: { unixShell: line, powerShell: line },
    });

    // The line works as it is, since the page was published before the server stopped.
    const without = await page.run(['incident', 'open', title, '--without-admin']);
    expect([without.exitCode, without.stderr]).toEqual([ExitCode.success, '']);
  });

  it('says so when no store is known, and when a command has no form without the admin', async () => {
    await page.stop();
    const elsewhere = join(page.folder, 'elsewhere');
    await mkdir(elsewhere);
    const admin = ['--admin', page.adminAddress];
    const open = await page.run(['incident', 'open', ...admin, '--', '-5% traffic'], elsewhere);
    expect(open.stderr).toContain(
      "run:\n  stainlex status incident open --without-admin -- '-5% traffic'\nAdd --store with the address",
    );
    const list = await page.run(['component', 'list', ...admin], elsewhere);
    expect(list.stderr).toContain('run:\n  stainlex status component list --without-admin\n');
    for (const group of ['draft', 'incident']) {
      const error = await readError(group, 'list');
      expect(error.commandLines).toBeNull();
      expect(error.message).toContain('works only through the admin');
    }
    const past = ['incident', 'open', 'x', '--backfill', '--started-at', '2026-01-01T10:00'];
    const error = await readError(...past);
    expect(error.commandLines).toBeNull();
    expect(error.message).toContain('Run the command again when it is back.');
  });

  it('says that a change may have been saved when no answer to it came', async () => {
    page.faults.set('POST', ['loseAnswer', 'loseAnswer', 'loseAnswer']);
    const { exitCode, stderr } = await page.run(['incident', 'open', 'Card payments fail']);
    expect(exitCode).toBe(ExitCode.failed);
    expect(stderr).toContain('may have been saved. Look at your status page first');
    expect(stderr).toContain("open 'Card payments fail' --without-admin\n");
    expect((await page.countRows()).incidents).toBe(1);
  });

  it('reports a change as saved when the admin falls silent after it', async () => {
    page.faults.set('GET', ['none', 'loseRequest', 'loseRequest', 'loseRequest']);
    const { exitCode, stdout } = await page.run(['incident', 'open', 'Card payments fail']);
    expect(exitCode).toBe(ExitCode.success);
    expect(stdout).toMatch(/^Saved\. The admin publishes it now, and readers see it at https:/);
    expect(stdout).toContain('Do not make the change again.');
  });

  it('sends no change to what is not the admin', async () => {
    for (const [fault, words] of [
      ['redirect', 'it sends the command on to'],
      ['signInPage', 'not from the admin of a status page'],
    ] as const) {
      page.faults.set('GET', [fault]);
      const { exitCode, stderr } = await page.run(['incident', 'open', 'Card payments fail']);
      expect(exitCode).toBe(ExitCode.failed);
      expect(stderr).toContain(words);
      expect(stderr).toContain("open 'Card payments fail' --without-admin\n");
    }
    page.faults.set('POST', ['redirect']);
    const { exitCode } = await page.run(['incident', 'open', 'Card payments fail']);
    expect(exitCode).toBe(ExitCode.failed);
    expect((await page.countRows()).incidents).toBe(0);
  });

  it('says why no key works after a restore, and what does', async () => {
    await waitForPage();
    await page.markRestored();
    const open = ['incident', 'open', 'Payments fail', '--message', 'We look into it.'];

    const refused = await page.run(open);
    expect(refused.exitCode).toBe(ExitCode.failed);
    expect(refused.stderr).toContain('No API key works until an owner has confirmed it on Home.');
    expect(refused.stderr).toContain('stainlex status <command> --without-admin');
    expect((await page.countRows()).incidents).toBe(0);

    const written = await page.run([...open, '--without-admin']);
    expect([written.exitCode, written.stderr]).toEqual([ExitCode.success, '']);
    expect((await page.readFolder('page')).get('index.html')).toContain('Payments fail');
  });

  it('warns on stderr that the key can be read on the way to another computer over http', async () => {
    const status = await page.core.loadStatus();
    const request = { commandArguments: [], signal: new AbortController().signal };
    const client = await status.openAdminClient({ ...request, adminAddress: page.adminAddress });
    // The page comes from the server of the test; only the address is another one.
    vi.spyOn(client, 'readPage').mockResolvedValue(await client.readPage());
    vi.spyOn(status, 'openAdminClient').mockResolvedValue(client);
    for (const [address, isWarned] of [
      ['http://status-admin.internal:8080', true],
      ['http://127.example.com', true],
      ['http://192.168.0.7', true],
      ['https://status-admin.example.com', false],
      ['http://localhost:8080', false],
      ['http://127.8.0.1', false],
      ['http://[::1]:8080', false],
    ] as const) {
      Object.defineProperty(client, 'adminAddress', { value: address, configurable: true });
      const { exitCode, stderr, stdout } = await page.run([
        ...['component', 'list', '--format', 'json'],
      ]);
      expect(exitCode).toBe(ExitCode.success);
      expect(JSON.parse(stdout)).toMatchObject({ adminAddress: address });
      expect([address, stderr]).toEqual([
        address,
        isWarned
          ? `warning: The API key goes to ${address} over plain http, where others on the way can read it. Use an https address.
`
          : '',
      ]);
    }
  });

  it('never shows the key, and says what is wrong with it', async () => {
    page.faults.set('GET', ['echoKey']);
    const echoed = await page.run(['component', 'list']);
    expect(echoed.stderr).toBe(
      'error: The admin did not do it. No  [2J Bearer … The API key is the one in STAINLEX_STATUS_TOKEN.\n',
    );
    vi.stubEnv('STAINLEX_STATUS_TOKEN', `${sentinelKey}-other`);
    const unknown = await page.run(['component', 'list']);
    expect(unknown.exitCode).toBe(ExitCode.failed);
    expect(unknown.stderr).toContain('Could not authenticate.');
    vi.stubEnv('STAINLEX_STATUS_TOKEN', `${sentinelKey}\nsecond line`);
    const broken = await page.run(['component', 'list']);
    expect(broken.exitCode).toBe(ExitCode.usage);
    expect(broken.stderr).toContain('does not hold an API key');
    vi.stubEnv('STAINLEX_STATUS_TOKEN', '');
    const missing = await page.run(['component', 'list']);
    expect(missing.stderr).toContain('STAINLEX_STATUS_TOKEN is not set.');
    vi.stubEnv('STAINLEX_STATUS_TOKEN', sentinelKey);
    const address = page.adminAddress.replace('//', `//ada:${sentinelKey}@`);
    const password = await page.run(['component', 'list', '--admin', address]);
    expect(password.stderr).toContain('It must have no name, no password');
  });
});
