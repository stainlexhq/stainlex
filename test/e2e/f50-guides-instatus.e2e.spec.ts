import { existsSync, realpathSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  type IInstatusAccount,
  InstatusStandIn,
  instatusStandInKey,
} from '../../packages/status-server/src/test-support/instatus-stand-in.spec-support.js';
import type { TestProcess } from './f50-cli-process.ts';
import { DockerStandIn, volumeOf } from './f50-docker-stand-in.ts';
import { instatusTestCertificate, instatusTestHosts } from './f50-instatus-certificate.ts';
import { InstatusPublicPage } from './f50-instatus-public-page.ts';
import { createFullAccount, hiddenComponent, instatusPreload } from './f50-instatus-stage.ts';
import { CommandGuide, fillIn, LaptopTerminal } from './f50-outage-guide.ts';
import { FolderPageStore } from './f50-page-store.ts';
import { until } from './f50-support.ts';

/**
 * F50, task 1911: the guide of the move from Instatus. Its commands are taken from the page itself and typed as they are, into
 * `DockerStandIn` and before the stand-ins for Instatus's API and public page. The import asks once in three seconds, as the real
 * Instatus wants, so each of its three readings takes some minutes.
 */

/** What the guide writes for the key. */
const keyInGuide = 'the-key-you-copied';

/** Bash on Windows rewrites a path such as `/tmp/list.csv` for a program of Windows. On a server nothing does. */
const keepPaths = "export MSYS2_ARG_CONV_EXCL='*'";

let folder: string;
let account: IInstatusAccount;
let instatus: InstatusStandIn;
let publicPage: InstatusPublicPage;
let docker: DockerStandIn;
let processes: TestProcess[];

beforeEach(async () => {
  // Windows may give the folder a short name (RUNNER~1), while a program in it reports the long one.
  folder = realpathSync.native(await mkdtemp(join(tmpdir(), 'stainlex-f50-instatus-')));
  account = createFullAccount();
  account.pages = account.pages.map((page) => ({
    ...{ ...page, customDomain: instatusTestHosts.team },
  }));
  publicPage = new InstatusPublicPage(account, ['cm0draft00000000000000000']);
  await publicPage.open();
  instatus = await InstatusStandIn.start(account, () => Date.now());
  const preloadPath = join(folder, 'preload.mjs');
  const certificatePath = join(folder, 'hosts.pem');
  await writeFile(preloadPath, instatusPreload);
  await writeFile(certificatePath, instatusTestCertificate);
  docker = await DockerStandIn.open(
    {},
    {
      NODE_OPTIONS: `--import ${pathToFileURL(preloadPath).href}`,
      NODE_EXTRA_CA_CERTS: certificatePath,
      INSTATUS_STAND_IN: instatus.localOrigin,
      INSTATUS_PAGE_PORT: String(publicPage.port),
    },
  );
  processes = [];
});

afterEach(async () => {
  await Promise.all(processes.map((process) => process.kill()));
  await docker.close();
  await Promise.all([instatus.close(), publicPage.close()]);
  await rm(folder, { recursive: true, force: true, maxRetries: 50, retryDelay: 100 });
});

/** Sets up a page as the quickstart does, as far as the sign-in link, and opens the link. @returns the folder of the page. */
async function startPage(type: (commands: readonly string[]) => Promise<string>): Promise<string> {
  const quickstart = new CommandGuide('quickstarts/status-page.md');
  const take = (heading: string): string[] =>
    quickstart.take(heading).map((command) => command.split('\n')[0] ?? '');
  await type([...take('1. Write the files'), ...take('1. Write the files')]);
  const place = join(folder, 'status-page');
  const printed = await type(['cd status-page', ...take('2. Start it')]);
  const link = new URL(/^https?:\/\/\S+\/sign-in\/link\/\S+$/mu.exec(printed)?.[0] ?? '');
  const signedIn = await fetch(`${docker.findAdmin(place)}${link.pathname}`, {
    ...{ method: 'POST', headers: { Origin: link.origin }, redirect: 'manual' },
  });
  expect(signedIn.status).toBe(303);
  return place;
}

describe('the guide of the move from Instatus (F50, task 1911)', { timeout: 840_000 }, () => {
  it('runs every command of the guide', async () => {
    const terminal = await LaptopTerminal.open(folder, (process) => {
      processes.push(process);
      return process;
    });
    await docker.install(join(folder, 'programs'));
    const type = (commands: readonly string[]): Promise<string> => terminal.typeInBash(commands);
    const place = await startPage(type);
    const guide = new CommandGuide('quickstarts/migrate-from-instatus.md');
    const readPage = (): Promise<string> =>
      readFile(join(place, 'page', 'index.html'), 'utf8').catch(() => '');

    const look = '2. See what would come over';
    const giveKey = fillIn(guide.take(look), { [keyInGuide]: instatusStandInKey });
    expect(guide.take(look, 'powershell')).toEqual([`$env:INSTATUS_API_KEY = "${keyInGuide}"`]);
    const enter = [keepPaths, 'cd status-page', ...giveKey];
    const readPeople = (): Promise<string> =>
      type([...enter, 'docker compose exec status stainlex status subscribers export']);

    const plan = await type([...enter, ...guide.take(look)]);
    expect(plan).toContain('Import Larkmoor from Instatus');
    expect(plan).toContain('3 people are confirmed at Instatus');
    expect(plan).toContain('Who left before your first import');
    expect(plan).toContain('Nothing was changed.');
    expect(await readPage()).toBe('');

    expect(await type([...enter, ...guide.take('3. Import')])).toContain('Larkmoor is imported');
    await until('the page has the incidents', async () =>
      (await readPage()).includes('South rope loose'),
    );
    expect(await readPage()).not.toContain(hiddenComponent.name);
    const asked = (await readPeople()).split(/\r?\n/u).filter((line) => line.includes('@'));
    expect(asked).toHaveLength(3);
    expect(asked.every((line) => line.includes('unconfirmed'))).toBe(true);

    account.people = account.people?.filter(({ id }) => id !== 'bob') ?? null;
    expect(await type([...enter, ...guide.take('6. Switch')])).toContain('1 person who left');
    expect(await readPeople()).not.toContain('bob@example.com');
    await type([...enter, ...guide.take('6. Switch')]);

    // The domain leads to the new page now, which proves nothing. So the import asks at the address that Instatus gave.
    publicPage.ownPage = new FolderPageStore(join(place, 'page'));
    publicPage.requests.length = 0;
    const last = await type([...enter, ...guide.take('7. Close Instatus after two weeks')]);
    expect(last).toContain('Nothing is new since the last import.');
    expect(publicPage.requests.slice(0, 2)).toEqual(
      [instatusTestHosts.team, instatusTestHosts.instatus].map((host) => `${host}/components.json`),
    );
    expect(guide.rest).toEqual([]);

    // The key was given for each command, and is not in the database.
    const database = join(volumeOf(place), 'status.sqlite');
    expect(existsSync(database)).toBe(true);
    expect(await readFile(database, 'latin1')).not.toContain(instatusStandInKey);
  });
});
