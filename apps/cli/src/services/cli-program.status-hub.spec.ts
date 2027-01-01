import { readFile } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { NodeGuardedFetchService } from '../../../../packages/status-runners/src/services/node-guarded-fetch.service.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import type {
  IStatusHubAddJsonReport,
  IStatusHubListJsonReport,
  IStatusHubRemoveJsonReport,
} from '../interfaces/i-status-hub-json-report.js';
import { ServedPage } from './status-admin.spec-support.js';

const guide = new URL('../../../../docs/cli/guides/status-page-hub.md', import.meta.url);

/** What each host says of itself; one that is not here is well, and one that says `null` is no status page. */
const indicators = new Map<string, string | null>([
  ['ledger-status.larkmoor.example', 'minor'],
  ['health.tidewater.example', null],
]);

/** A name as a page gives it: `payouts-status.larkmoor.example` is Larkmoor Payouts. */
function toPageName(host: string): string {
  const [first = ''] = host.split('-');
  return `Larkmoor ${first.charAt(0).toUpperCase()}${first.slice(1)}`;
}

let page: ServedPage;
let fetchPage: Mock<NodeGuardedFetchService['fetch']>;

/** Runs a command that must work, and reads its JSON document. */
async function runAsJson<T>(...args: readonly string[]): Promise<T> {
  const { exitCode, stderr, stdout } = await page.run([...args, '--format', 'json']);
  expect([args, exitCode, stderr], stdout).toEqual([args, ExitCode.success, '']);
  return JSON.parse(stdout) as T;
}

const list = (): Promise<IStatusHubListJsonReport> => runAsJson('hub', 'list');

beforeEach(async () => {
  fetchPage = vi.spyOn(NodeGuardedFetchService.prototype, 'fetch').mockImplementation((request) => {
    const { hostname, pathname } = new URL(request.address);
    const indicator = indicators.has(hostname) ? indicators.get(hostname) : 'none';
    const isSummary = pathname === '/api/v2/summary.json';
    const summary = { page: { name: toPageName(hostname) }, status: { indicator } };
    return Promise.resolve({
      ...{ address: request.address, entityTag: null, retryAfter: null },
      status: isSummary && indicator !== null ? 200 : 404,
      body: new TextEncoder().encode(JSON.stringify(summary)),
    });
  });
  page = await ServedPage.open();
});

afterEach(async () => {
  await page.close();
  vi.restoreAllMocks();
});

describe('stainlex status hub (F50, task 1859)', () => {
  it('adds twenty addresses from one command', async () => {
    const hosts = Array.from(
      { length: 20 },
      (_, place) => `part${String(place)}-status.example.com`,
    );

    const report = await runAsJson<IStatusHubAddJsonReport>(
      ...['hub', 'add', ...hosts, '--group', 'Products'],
    );

    expect(report).toMatchObject({ isRecorded: true, alreadyListed: [], publishingProblem: null });
    expect(report.added).toHaveLength(20);
    const { linkedPages } = await list();
    expect(linkedPages.map(({ url }) => url)).toEqual(hosts.map((host) => `https://${host}`));
    expect(
      new Set(linkedPages.map(({ group, status }) => `${group ?? ''} ${status ?? ''}`)),
    ).toEqual(new Set(['Products operational']));
    // Run again after half of it was done, it adds what is missing and nothing twice.
    const more = await runAsJson<IStatusHubAddJsonReport>(
      'hub',
      'add',
      ...hosts,
      'new.example.com',
    );
    expect(more.added.map(({ url }) => url)).toEqual(['https://new.example.com']);
    expect(more.alreadyListed).toHaveLength(20);
  });

  it('looks up and adds nothing with --dry-run', async () => {
    const hosts = ['ledger-status.larkmoor.example', 'payouts-status.larkmoor.example'];

    const { exitCode, stdout } = await page.run(['hub', 'add', ...hosts, '--dry-run']);

    expect(exitCode).toBe(ExitCode.success);
    expect(stdout).toContain('Larkmoor Ledger: Degraded performance');
    expect(stdout).toContain('Larkmoor Payouts: Operational');
    expect(fetchPage).toHaveBeenCalled();
    expect((await list()).linkedPages).toEqual([]);
    expect(page.seen.map(({ method, path }) => `${method} ${path}`)).not.toContainEqual(
      expect.stringMatching(/^POST .*\/linked-pages$/),
    );
  });

  it('adds none when one of them cannot be added, and says which and what helps', async () => {
    const hosts = [
      'payouts-status.larkmoor.example',
      'health.tidewater.example',
      'status.example.com',
    ];

    const { exitCode, stderr } = await page
      .run(['hub', 'add', ...hosts])
      .catch((error: unknown) => ({ exitCode: null, stderr: String(error) }));

    expect(exitCode).toBe(ExitCode.usage);
    expect(stderr).toContain('https://health.tidewater.example');
    expect(stderr).toContain('--link-only');
    expect(stderr).toContain('This is this status page itself.');
    expect(stderr).not.toContain('payouts-status');
    expect((await list()).linkedPages).toEqual([]);
  });

  it('adds a link without a state under a name, and removes it', async () => {
    const add = ['hub', 'add', 'health.tidewater.example', '--link-only', '--name', 'Tidewater'];
    const { added } = await runAsJson<IStatusHubAddJsonReport>(...add);
    expect(added).toMatchObject([{ name: 'Tidewater', is_read: false, status: null }]);

    const id = added[0]?.id ?? '';
    const { removed } = await runAsJson<IStatusHubRemoveJsonReport>('hub', 'remove', id);
    expect(removed).toMatchObject({ id, name: 'Tidewater' });
    expect((await list()).linkedPages).toEqual([]);
    expect((await page.run(['hub', 'remove', id])).exitCode).toBe(ExitCode.usage);
    expect((await page.run(['hub', 'add', 'a.example', 'b.example', '--name', 'X'])).exitCode).toBe(
      ExitCode.usage,
    );
  });

  it('runs every command block of the guide as it is written', async () => {
    const text = await readFile(guide, 'utf8');
    const blocks = [...text.matchAll(/```sh\n(\$ stainlex status hub [^\n]+)\n([^]*?)```/g)];
    expect(blocks.length).toBeGreaterThanOrEqual(4);
    // Each run gives ids of its own; what stands in the guide is as long.
    const ids = new Map<string, string>();
    const hide = (output: string): string => output.replace(/\b[a-z0-9]{12}\b/g, '<id>');

    for (const [, line = '', printed = ''] of blocks) {
      const args = [...line.slice('$ stainlex status '.length).matchAll(/"([^"]*)"|(\S+)/g)].map(
        ([, quoted, plain = '']) => quoted ?? plain,
      );
      const { exitCode, stdout } = await page.run(args.map((one) => ids.get(one) ?? one));
      expect([line, exitCode]).toEqual([line, ExitCode.success]);
      expect(hide(stdout), line).toBe(hide(printed));
      const real = stdout.match(/\b[a-z0-9]{12}\b/g) ?? [];
      (printed.match(/\b[a-z0-9]{12}\b/g) ?? []).forEach((written, place) => {
        ids.set(written, real[place] ?? '');
      });
    }
    // The rest of the guide is said in words, so no block is left out.
    expect(text.match(/^\$ /gm)).toHaveLength(blocks.length);
  });
});
