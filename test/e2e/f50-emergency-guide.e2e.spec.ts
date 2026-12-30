import { copyFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { ISiteEvent } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { apiKey, plannedDowntimeName, seededPageId } from './f50-page-seed.ts';
import { PublicAddress, S3PageStore } from './f50-page-store.ts';
import { storeSecret } from './f50-s3-store.ts';
import { fillIn, LaptopTerminal, OutageGuide } from './f50-outage-guide.ts';
import { expectSuccess, StatusStage } from './f50-support.ts';

/**
 * F50, task 1743: the commands of the runbook for an outage, `docs/cli/guides/status-page-outage.md`, taken from the page itself
 * and typed into a shell. Only what belongs to one's own page is filled in: the addresses, the keys and the version of stainlex.
 */

const testTimeoutMs = 300_000;
const opensIncident = '3. Open the incident';
const incidentName = 'Card payments are failing';

let address: PublicAddress;
let stage: StatusStage;
let terminal: LaptopTerminal;
let guide: OutageGuide;

/** @returns what a reader puts in place of the guide's endpoint and key. */
function describeOwnKey(owner: string): Record<string, string> {
  return {
    'https://your-endpoint.example.com': stage.s3.endpoint,
    AKIDEXAMPLE: `MarkedPrivateKey-${owner}`,
    'the-secret-you-keep': storeSecret,
  };
}

/** Reads what readers see under a name, the newest first. */
async function readEvents(name: string): Promise<ISiteEvent[]> {
  return (await stage.fetchModel()).events.filter((event) => event.name === name);
}

beforeEach(async () => {
  address = await PublicAddress.open();
  stage = await StatusStage.open('an S3 store', address);
  terminal = await LaptopTerminal.open(stage.laptopFolder, (process) => stage.keep(process));
  guide = new OutageGuide();
});

afterEach(async () => {
  await stage.close();
  await address.close();
});

describe('the runbook for an outage (F50, task 1743)', { timeout: testTimeoutMs }, () => {
  it('works in bash as it is written, with every command it has', async () => {
    const admin = await stage.serve();
    await stage.waitForCatchUp();
    await terminal.typeInBash(
      fillIn(guide.take('With the admin'), {
        'the-key-you-were-given': apiKey,
        'https://status-admin.example.net': admin,
      }),
    );
    await stage.waitForCatchUp();
    expect(await readEvents(incidentName)).toMatchObject([{ state: 'investigating' }]);
    const resolve = ['incident', 'resolve', '--admin', admin];
    const place = stage.describeLaptop();
    const environment = { ...place.environment, STAINLEX_STATUS_TOKEN: apiKey };
    await expectSuccess(stage.start(resolve, { ...place, environment }));
    await stage.waitForCatchUp();
    await stage.killServer();

    const key = fillIn(guide.take('1. Say which store it is'), describeOwnKey('laptop'));
    const inPowerShell = guide.take('1. Say which store it is', 'powershell');
    expect(fillIn(inPowerShell, describeOwnKey('laptop')).map(toVariable)).toEqual(
      key.map(toVariable),
    );
    const list = await terminal.typeInBash([...key, ...guide.take('2. See what is on the page')]);
    expect(list).toContain('Payments');
    const opened = await terminal.typeInBash([...key, ...guide.take(opensIncident)]);
    expect(opened).toContain(`${address.url}/incidents/`);
    expect((await readEvents(incidentName))[0]).toMatchObject({ state: 'investigating' });
    await terminal.typeInBash([...key, ...guide.take('4. Post updates, and resolve it')]);
    const [resolved] = await readEvents(incidentName);
    expect(resolved?.updates.map(({ state }) => state)).toEqual([
      ...['resolved', 'identified', 'investigating'],
    ]);

    const [start = '', finish = '', cancel = '', ...others] = guide.take('Planned downtime');
    expect(others).toEqual([]);
    await terminal.typeInBash([...key, start]);
    expect(await readEvents(plannedDowntimeName)).toMatchObject([{ state: 'in_progress' }]);
    await terminal.typeInBash([...key, finish]);
    expect(await readEvents(plannedDowntimeName)).toMatchObject([{ state: 'completed' }]);
    const tomorrow = `${new Date(Date.now() + 86_400_000).toISOString().slice(0, 16)}Z`;
    const window = ['--component', 'webhooks', '--start', tomorrow, '--for', '1h'];
    await stage.change('downtime', 'add', 'Move to a new host', ...window);
    await terminal.typeInBash([...key, cancel]);
    expect(await readEvents('Move to a new host')).toMatchObject([{ state: 'cancelled' }]);

    await terminal.typeInBash([...key, ...guide.take('Practise it')]);
    expect([...(await stage.store.readAll()).keys()]).toContain('drill.json');
    expect(await readEvents('Drill')).toEqual([]);
    await stage.expectWholePage();

    await expectMovedPage();
    expect(guide.rest).toEqual([]);
  });

  it.skipIf(process.platform !== 'win32')('works in Windows PowerShell', async () => {
    await stage.serve();
    await stage.waitForCatchUp();
    await stage.killServer();
    const inPowerShell = guide.take('1. Say which store it is', 'powershell');
    const key = fillIn(inPowerShell, describeOwnKey('laptop'));
    const list = await terminal.typeInPowerShell([
      ...key,
      ...guide.take('2. See what is on the page'),
    ]);
    expect(list).toContain('Payments');
    // The guide breaks this line for bash, so here it is typed as one.
    const open = guide.take(opensIncident).map((command) => command.replaceAll(/ \\\n +/gu, ' '));
    await terminal.typeInPowerShell([...key, ...open]);
    expect(await readEvents(incidentName)).toMatchObject([
      { state: 'investigating', components: [{ status: 'major_outage' }] },
    ]);
  });
});

/** @returns the name and the value that a line of either shell sets. */
function toVariable(line: string): string[] {
  const [, name = '', value = ''] = /^(?:export |\$env:)(\w+) ?= ?"?([^"]*)"?$/u.exec(line) ?? [];
  return [name, value];
}

/** Types the two ways to a second store: from the page's address, and from a backup when not even that answers. */
async function expectMovedPage(): Promise<void> {
  const heading = "The page's store is down too";
  const { s3, laptopFolder } = stage;
  const variables = Object.entries(s3.describeKey('mover'));
  const key = variables.map(([name, value]) => `export ${name}=${value}`);
  const second = new S3PageStore(s3, 's3://acme-status-2');
  await writeFile(join(laptopFolder, 'status.yml'), `publicUrl: ${address.url}\n`);
  const before = await stage.fetchModel();
  await terminal.typeInBash([...key, ...guide.take(heading)]);
  address.store = second;
  expect((await stage.fetchModel()).events).toEqual(before.events);
  await stage.expectWholePage();

  for (const path of (await second.readAll()).keys()) {
    await s3.files.deleteObject('acme-status-2', path);
  }
  await expectSuccess(stage.startOnHost(['backup']));
  const backups = join(stage.hostFolder, 'MarkedPrivateBackups', seededPageId);
  const newest = (await readdir(backups)).sort().at(-1) ?? '';
  await copyFile(join(backups, newest), join(laptopFolder, 'backup.sqlite'));
  address.store = null;
  await terminal.typeInBash([...key, ...guide.take(heading)]);
  address.store = second;
  expect(await stage.fetchText('index.html')).toContain(plannedDowntimeName);
  await stage.expectWholePage();
}
