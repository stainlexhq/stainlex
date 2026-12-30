import { existsSync, realpathSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { diagnosticCatalogue } from '@stainlex/diagnostics';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { repositoryRoot } from './e2e-support.js';
import type { TestProcess } from './f50-cli-process.ts';
import { DockerStandIn, volumeOf } from './f50-docker-stand-in.ts';
import { CommandGuide, LaptopTerminal } from './f50-outage-guide.ts';
import { S3Store } from './f50-s3-store.ts';
import { until } from './f50-support.ts';

/**
 * F50, task 1777: the documents of the status page. The commands of the quickstart are taken from the page itself and typed into
 * a shell as they are. `docker` is a stand-in there that runs the command line of this branch: see `DockerStandIn`.
 */

const testTimeoutMs = 300_000;

/** The two headings of the page that have the same steps, one for the laptop and one for the server. */
const headings = {
  laptop: { write: '1. Write the files', start: '2. Start it', remove: '4. Remove it' },
  online: { write: '2. Write the files', start: '3. Start it and publish' },
};

const shellNames = process.platform === 'win32' ? ['bash', 'PowerShell'] : ['bash'];

let folder: string;
let store: S3Store;
let docker: DockerStandIn;
let processes: TestProcess[];

beforeEach(async () => {
  // Windows may give the folder a short name (RUNNER~1), while a program in it reports the long one.
  folder = realpathSync.native(await mkdtemp(join(tmpdir(), 'stainlex-f50-guides-')));
  store = await S3Store.open();
  docker = await DockerStandIn.open(store.describeKey('server'));
  processes = [];
});

afterEach(async () => {
  await Promise.all(processes.map((process) => process.kill()));
  await docker.close();
  await store.close();
  await rm(folder, { recursive: true, force: true, maxRetries: 50, retryDelay: 100 });
});

/** Opens a terminal in a new folder. @returns what types into it. */
async function openTerminal(
  name: string,
  shell: string,
): Promise<(commands: readonly string[]) => Promise<string>> {
  const place = join(folder, name);
  await mkdir(place);
  const terminal = await LaptopTerminal.open(place, (process) => {
    processes.push(process);
    return process;
  });
  await docker.install(join(place, 'programs'));
  return shell === 'bash'
    ? (commands): Promise<string> => terminal.typeInBash(commands)
    : (commands): Promise<string> => terminal.typeInPowerShell(commands);
}

/** Takes the line that both shells have in words of their own, and checks that it is the same but for these. */
function takeInit(guide: CommandGuide, heading: string, shell: string): string[] {
  const inBash = guide.take(heading).map((command) => command.split('\n')[0] ?? '');
  const inPowerShell = guide.take(heading, 'powershell');
  const alike = inBash.map((line) =>
    line.replace(' --user "$(id -u):$(id -g)"', '').replace('$PWD', 'PWD'),
  );
  expect(inPowerShell.map((line) => line.replace(/\$\{PWD\}/u, 'PWD'))).toEqual(alike);
  return shell === 'bash' ? inBash : inPowerShell;
}

/** Takes commands without the output that the page shows under them. */
function takeCommands(guide: CommandGuide, heading: string): string[] {
  return guide.take(heading).map((command) => command.split('\n')[0] ?? '');
}

/** Opens the printed link and sends the form of the set-up, as a browser does. */
async function setUpPage(place: string, printed: string): Promise<void> {
  const link = new URL(/^https?:\/\/\S+\/sign-in\/link\/\S+$/mu.exec(printed)?.[0] ?? '');
  const admin = docker.findAdmin(place);
  const origin = { Origin: link.origin };
  const signedIn = await fetch(`${admin}${link.pathname}`, {
    ...{ method: 'POST', headers: origin, redirect: 'manual' },
  });
  const cookie = /__Host-session=[^;]+/u.exec(signedIn.headers.getSetCookie().join('\n'))?.[0];
  const headers = { ...origin, Cookie: cookie ?? '' };
  const form = await (await fetch(`${admin}/set-up`, { headers })).text();
  const readField = (name: string): string =>
    new RegExp(`name="${name}" value="([^"]*)"`, 'u').exec(form)?.[1] ?? '';
  const body = new URLSearchParams({
    ...{ formToken: readField('formToken'), pageId: readField('pageId') },
    ...{ name: 'Larkmoor', components: 'Website\nAPI\nPayments', timeZone: 'UTC' },
  });
  const answer = await fetch(`${admin}/set-up`, {
    ...{ method: 'POST', headers, body, redirect: 'manual' },
  });
  expect(answer.status).toBe(303);
}

describe('the quickstart of the status page (F50, task 1777)', { timeout: testTimeoutMs }, () => {
  it.each(shellNames)('runs every command block of the quickstart, in %s', async (shell) => {
    const guide = new CommandGuide('quickstarts/status-page.md');

    const { laptop, online } = headings;
    const typeOnLaptop = await openTerminal('laptop', shell);
    const page = join(folder, 'laptop', 'status-page');
    const enter = ['cd status-page'];
    await typeOnLaptop([
      ...takeCommands(guide, laptop.write),
      ...takeInit(guide, laptop.write, shell),
    ]);
    expect((await readdir(page)).sort()).toEqual([
      ...['.env', 'compose.yml', 'monitors', 'page', 'status.yml'],
    ]);
    await setUpPage(page, await typeOnLaptop([...enter, ...takeCommands(guide, laptop.start)]));
    const readPage = (): Promise<string> =>
      readFile(join(page, 'page', 'index.html'), 'utf8').catch(() => '');
    await until('the page is in its folder', async () => (await readPage()).includes('Payments'));
    await typeOnLaptop([...enter, ...takeCommands(guide, laptop.remove)]);
    expect(existsSync(volumeOf(page))).toBe(false);

    const typeOnServer = await openTerminal('server', shell);
    const printed = await typeOnServer(takeInit(guide, online.write, shell));
    expect(printed).toContain('Wrote status.yml');
    const server = join(folder, 'server');
    await setUpPage(server, await typeOnServer(takeCommands(guide, online.start)));
    const readStored = (): string =>
      Buffer.from(store.readBucket('acme-status').get('index.html') ?? []).toString('utf8');
    await until('the page is in the store', () =>
      Promise.resolve(readStored().includes('Payments')),
    );

    expect(guide.rest).toEqual([]);
  });
});

describe('the codes of the status page (F50, task 1777)', () => {
  it('names every Status code in the docs', async () => {
    const codes = diagnosticCatalogue
      .map(({ code }) => code)
      .filter((code) => code.startsWith('Status/'));
    const docs = join(repositoryRoot, 'docs');
    const pages = (await readdir(docs, { recursive: true })).filter((path) => path.endsWith('.md'));
    const named = new Set<string>();
    const known = new Set<string>(codes);
    for (const path of pages) {
      const text = await readFile(join(docs, path), 'utf8');
      for (const [code] of text.matchAll(/Status\/[A-Z][A-Za-z]+/gu)) named.add(code);
    }
    const agentsPage = await readFile(join(docs, 'agents', 'status.md'), 'utf8');

    expect(codes.length).toBeGreaterThan(0);
    expect(codes.filter((code) => !agentsPage.includes(`\`${code}\``))).toEqual([]);
    expect([...named].filter((code) => !known.has(code))).toEqual([]);
  });
});
