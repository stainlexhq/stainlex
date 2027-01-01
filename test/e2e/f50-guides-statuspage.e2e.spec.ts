import { existsSync, realpathSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  readRecordedAccount,
  standInKey,
  statuspageOrigin,
  StatuspageStandIn,
} from '../../packages/status-server/src/test-support/statuspage-stand-in.spec-support.js';
import { repositoryRoot } from './e2e-support.js';
import type { TestProcess } from './f50-cli-process.ts';
import { DockerStandIn, volumeOf } from './f50-docker-stand-in.ts';
import { CommandGuide, fillIn, LaptopTerminal } from './f50-outage-guide.ts';
import { until } from './f50-support.ts';

/**
 * F50, task 1811: the guide of the move from Statuspage. Its commands are taken from the page itself and typed as they are, into
 * `DockerStandIn` and before a stand-in for Statuspage that gives the recorded answers of a trial page. The import asks once a
 * second, as the real Statuspage wants, so each reading takes most of a minute.
 */

/** The page of the command is generated from the command line itself, so it is there exactly when the command is (task 1808). */
const commandPage = join(repositoryRoot, 'docs/cli/commands/status-import-statuspage.md');

const options = { skip: !existsSync(commandPage), timeout: 600_000 };

/** Sends every call for Statuspage to the stand-in, so that the real command line reaches no real host. */
const preload = `const { fetch: send } = globalThis;
globalThis.fetch = (address, options) =>
  send(String(address).replace(${JSON.stringify(statuspageOrigin)}, process.env.STATUSPAGE_STAND_IN), options);
`;

/** What the guide writes for the key. */
const keyInGuide = 'the-key-you-copied';

/** Bash on Windows rewrites a path such as `/tmp/list.csv` for a program of Windows. On a server nothing does. */
const keepPaths = "export MSYS2_ARG_CONV_EXCL='*'";

let folder: string;
let statuspage: StatuspageStandIn;
let docker: DockerStandIn;
let processes: TestProcess[];

beforeEach(async () => {
  // Windows may give the folder a short name (RUNNER~1), while a program in it reports the long one.
  folder = realpathSync.native(await mkdtemp(join(tmpdir(), 'stainlex-f50-move-')));
  statuspage = await StatuspageStandIn.start(readRecordedAccount());
  const preloadPath = join(folder, 'preload.mjs');
  await writeFile(preloadPath, preload);
  docker = await DockerStandIn.open(
    {},
    {
      NODE_OPTIONS: `--import ${pathToFileURL(preloadPath).href}`,
      STATUSPAGE_STAND_IN: statuspage.localOrigin,
    },
  );
  processes = [];
});

afterEach(async () => {
  await Promise.all(processes.map((process) => process.kill()));
  await docker.close();
  await statuspage.close();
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

describe('the guide of the move from Statuspage (F50, task 1811)', options, () => {
  it('runs every command block of the migration guide against the recorded account', async () => {
    const terminal = await LaptopTerminal.open(folder, (process) => {
      processes.push(process);
      return process;
    });
    await docker.install(join(folder, 'programs'));
    const type = (commands: readonly string[]): Promise<string> => terminal.typeInBash(commands);
    const place = await startPage(type);
    const guide = new CommandGuide('quickstarts/migrate-from-statuspage.md');
    const readPage = (): Promise<string> =>
      readFile(join(place, 'page', 'index.html'), 'utf8').catch(() => '');

    const look = '2. See what would come over';
    const giveKey = fillIn(guide.take(look), { [keyInGuide]: standInKey });
    expect(guide.take(look, 'powershell')).toEqual([`$env:STATUSPAGE_API_KEY = "${keyInGuide}"`]);
    const enter = [keepPaths, 'cd status-page', ...giveKey];

    const plan = await type([...enter, ...guide.take(look)]);
    expect(plan).toContain('Import Larkmoor from Statuspage');
    expect(plan).toContain('Nothing was changed.');
    expect(await readPage()).toBe('');

    expect(await type([...enter, ...guide.take('3. Import')])).toContain('Larkmoor is imported');
    await until('the page has the incidents', async () =>
      (await readPage()).includes('Card payments fail for some banks'),
    );

    const own = '6. Bring a list of your own';
    const list = `${guide.take(own, 'csv').join('\n')}\n`;
    await writeFile(join(place, 'list.csv'), list);
    await writeFile(join(place, 'staff.csv'), 'email\nstaff@example.com\n');
    await type([...enter, ...guide.take(own), ...guide.take(own)]);
    const people = await type([
      ...enter,
      'docker compose exec status stainlex status subscribers export',
    ]);
    const readRow = (address: string): string =>
      people.split(/\r?\n/u).find((line) => line.includes(address)) ?? '';
    expect(readRow('grace@example.com')).toContain('active');
    expect(readRow('linus@example.com')).toContain('Card payments; Website');
    expect(readRow('ken@example.com')).toContain('unconfirmed');
    expect(readRow('staff@example.com')).toContain('Staff list, told on joining');

    expect(await type([...enter, ...guide.take('7. Switch')])).toContain('Larkmoor is imported');
    await type([...enter, ...guide.take('7. Switch')]);
    const last = await type([...enter, ...guide.take('8. Keep Statuspage for two weeks')]);
    expect(last).toContain('Larkmoor is imported');
    expect(guide.rest).toEqual([]);

    // The key was given four times, and is not in the database.
    const database = await readFile(join(volumeOf(place), 'status.sqlite'), 'latin1');
    expect(database).not.toContain(standInKey);
  });
});
