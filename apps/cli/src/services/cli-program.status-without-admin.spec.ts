import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { cliResultSchemaVersion, stainlexVersion } from '@stainlex/core';
import type { ISiteModel } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import type { IStatusChangeJsonReport } from '../interfaces/i-status-change-json-report.js';
import { AbandonedPage } from './status-without-admin.spec-support.js';

/** What a host has set, and a laptop has not. */
const otherSecrets = [
  ...['STAINLEX_STATUS_TOKEN', 'STAINLEX_STATUS_BACKUP_S3_ACCESS_KEY_ID', 'AWS_ACCESS_KEY_ID'],
  ...['GOOGLE_CLIENT_SECRET', 'GITHUB_CLIENT_SECRET', 'SMTP_URL', 'STATUS_SLACK_WEBHOOK_URL'],
];

let page: AbandonedPage;

/** Runs a command that must work, and reads its JSON document. */
async function changeAsJson(...args: readonly string[]): Promise<IStatusChangeJsonReport> {
  const [exitCode, { stderr, stdout }] = await page.runWithoutAdmin(...args, '--format', 'json');
  expect([exitCode, stderr]).toEqual([ExitCode.success, '']);
  return JSON.parse(stdout) as IStatusChangeJsonReport;
}

/** @returns the status each component shows. */
function listShown({ components }: ISiteModel): string[] {
  return components.map(({ shownStatus }) => shownStatus);
}

beforeEach(async () => {
  page = await AbandonedPage.open();
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await page.close();
});

describe('stainlex status incident --without-admin (F50, task 1741)', () => {
  it('opens an incident with every other secret unset', async () => {
    otherSecrets.forEach((name) => vi.stubEnv(name, undefined));
    // Nothing but publishTo is right.
    await writeFile(
      join(page.folder, 'status.yml'),
      'publishTo: ./page\nadminUrl: 7\nsignIn:\n  google: { clientSecret: "{{env.NOT_SET}}" }\nnoSuchKey: 1\n',
    );
    const loadServerModule = vi.spyOn(await page.core.loadStatus(), 'loadServerModule');
    const openDatabase = vi.spyOn(await page.core.loadStatus(), 'openDatabase');
    const [exitCode, { stderr, stdout }] = await page.run(
      ...['incident', 'open', 'Card payments fail', '--without-admin'],
    );

    expect([exitCode, stderr]).toEqual([ExitCode.success, '']);
    const [incident] = (await page.readModel()).events;
    expect(incident).toMatchObject({
      ...{ name: 'Card payments fail', state: 'investigating' },
      updates: [{ text: 'We are looking into this.' }],
    });
    const address = `https://status.example.com/incidents/${incident?.id ?? ''}`;
    expect(stdout).toContain(`Published. Readers see it at ${address}\n`);
    expect([...(await page.readFolder()).keys()]).toContain(
      `incidents/${incident?.id ?? ''}/index.html`,
    );
    // The lines to go on with name no store, as this one had none.
    expect(stdout).toContain(
      `stainlex status incident resolve ${incident?.id ?? ''} --without-admin\n`,
    );
    expect(stdout).toContain('Nobody was emailed. When the admin is back, it takes this change in');
    expect(loadServerModule).not.toHaveBeenCalled();
    expect(openDatabase).not.toHaveBeenCalled();
  });

  it('says of which component what is wrong, adds an update and resolves', async () => {
    const opened = await changeAsJson(
      ...['incident', 'open', 'Card payments fail', '--state', 'identified'],
      ...['--component', 'payments-api=major', '--component', 'Webhooks=Partial outage'],
      ...['--message', 'We found it.', '--started-at', '09:30'],
    );
    expect(opened).toMatchObject({
      ...{
        schemaVersion: cliResultSchemaVersion,
        storeAddress: './page',
        isRecorded: true,
        isPublished: true,
      },
      ...{ result: 'published', error: null, plannedKeys: null, waitingFileIds: [] },
      event: { state: 'identified', startedAtMs: Date.parse('2026-12-29T14:30:00.000Z') },
      components: [{ shownStatus: 'major_outage' }, { shownStatus: 'partial_outage' }],
    });
    expect(listShown(await page.readModel())).toEqual([
      ...['major_outage', 'partial_outage', 'operational'],
    ]);

    page.clock.advance(60_000);
    // Only one is open, so it need not be named.
    const [updateCode, { stdout }] = await page.runWithoutAdmin(
      ...['incident', 'update', '--component', 'webhooks=operational'],
    );
    expect(updateCode).toBe(ExitCode.success);
    expect(stdout).toContain('Card payments fail: Identified\n  We know what is wrong.\n');
    expect(stdout).toContain('If somebody in your team had set it by hand, the page does not tell');

    page.clock.advance(60_000);
    const resolved = await changeAsJson('incident', 'resolve', opened.publicAddress);
    expect(resolved.event?.state).toBe('resolved');
    expect(resolved.event?.resolvedAtMs).toBe(page.clock.now().getTime());
    // Without a text it says the usual sentence, with the components the incident names.
    const incident = (await page.readModel()).events.find(({ id }) => id === opened.event?.id);
    expect(incident?.updates[0]?.text).toBe(
      'This is resolved. The problem with Payments API and Webhooks is over.',
    );
    expect(listShown(await page.readModel())).toEqual([
      'operational',
      'operational',
      'operational',
    ]);
  });

  it('lists what is open when an id is missing or wrong', async () => {
    const [noneCode, none] = await page.runWithoutAdmin('incident', 'resolve');
    expect([noneCode, none.stderr]).toEqual([
      ExitCode.usage,
      'error: Name the incident by its id. Nothing is open. Nothing was written.\n',
    ]);
    const { event: first } = await changeAsJson('incident', 'open', 'Card payments fail');
    page.clock.advance(1000);
    const { event: second } = await changeAsJson('incident', 'open', 'Exports are late');
    const open = [second, first].map((event) => `${event?.id ?? ''} (${event?.name ?? ''})`);
    const before = await page.readFolder();
    for (const args of [['resolve'], ['update', 'nosuchid0000', '--message', 'x']]) {
      const [exitCode, { stderr }] = await page.runWithoutAdmin('incident', ...args);
      expect(exitCode).toBe(ExitCode.usage);
      expect(stderr).toContain(`Open now: ${open.join(', ')}.`);
    }
    expect(await page.readFolder()).toEqual(before);
  });

  it('refuses --tell with --without-admin and says why', async () => {
    const before = await page.readFolder();
    const [exitCode, { stderr, stdout }] = await page.runWithoutAdmin(
      ...['incident', 'open', 'Card payments fail', '--tell', 'everyone'],
    );

    expect([exitCode, stdout]).toEqual([ExitCode.usage, '']);
    expect(stderr).toBe(
      'error: --tell needs the admin, which has the list of your subscribers. Without the admin nobody is emailed. Leave --tell out. Nothing was written.\n',
    );
    expect(await page.readFolder()).toEqual(before);
  });

  it('says what a drill would write', async () => {
    const before = await page.readFolder();
    const open = ['incident', 'open', 'Card payments fail', '--component', 'Webhooks=major'];
    const [exitCode, { stdout }] = await page.runWithoutAdmin(...open, '--drill');

    expect(exitCode).toBe(ExitCode.success);
    expect(stdout).toMatch(/^This was a drill\. Readers see nothing of it\.\n/);
    expect(stdout).toContain('It wrote only drill.json');
    expect(stdout).toMatch(/\n {2}emergency\/[a-z0-9]{12}\.json\n/);
    expect(stdout).toContain('\n  publish.json\n  live.json\n');
    expect(stdout).toContain('Readers would see:\n  Card payments fail: Investigating\n');

    const [, dryRun] = await page.runWithoutAdmin(...open, '--dry-run');
    expect(dryRun.stdout).toMatch(/^Nothing was written\. Readers would see:\n {2}Card payments/);
    expect(dryRun.stdout).not.toContain('publish.json');
    const report = await changeAsJson(...open, '--drill');
    expect(report).toMatchObject({ isRecorded: false, isPublished: false, notes: [] });
    expect(report.plannedKeys).toContain('publish.json');
    const after = await page.readFolder();
    expect(after.delete('drill.json')).toBe(true);
    expect(after).toEqual(before);
  });

  it('leaves the time of a drill in the store, and nothing after a dry run', async () => {
    const open = ['incident', 'open', 'Card payments fail'];
    await page.runWithoutAdmin(...open, '--dry-run');
    expect((await page.readFolder()).has('drill.json')).toBe(false);

    await page.runWithoutAdmin(...open, '--drill');
    page.clock.advance(60_000);
    const report = await changeAsJson(...open, '--drill');
    const record: unknown = JSON.parse((await page.readFolder()).get('drill.json') ?? '');
    expect(record).toEqual({ at: '2026-12-29T15:01:00.000Z', generator: stainlexVersion });
    expect(report.drill).toEqual(record);
    // Whoever publishes next leaves it alone.
    await changeAsJson(...open);
    expect((await page.readFolder()).has('drill.json')).toBe(true);
  });

  it('fails a drill when the key may not write', async () => {
    await mkdir(join(page.folder, 'page', 'drill.json', 'blocked'), { recursive: true });
    const [exitCode, { stderr, stdout }] = await page.runWithoutAdmin(
      ...['incident', 'open', 'Card payments fail', '--drill'],
    );
    expect([exitCode, stdout]).toEqual([ExitCode.failed, '']);
    expect(stderr).toMatch(/^error: The drill failed, because the store could not be written to/);
  });

  it('needs --without-admin, and a store', async () => {
    const [adminCode, admin] = await page.run('incident', 'open', 'Card payments fail');
    expect(adminCode).toBe(ExitCode.usage);
    expect(admin.stderr).toContain('Add --without-admin');
    const [storeCode, store] = await page.run('incident', 'open', 'x', '--without-admin');
    expect(storeCode).toBe(ExitCode.usage);
    expect(store.stderr).toContain('--store s3://acme-status');
  });

  it('says that nothing was written when the store cannot be read', async () => {
    const [exitCode, { stderr, stdout }] = await page.run(
      ...['incident', 'open', 'Card payments fail', '--without-admin', '--store', './empty'],
    );
    expect([exitCode, stdout]).toEqual([ExitCode.failed, '']);
    expect(stderr).toMatch(
      /^error: Nothing was written, because the page in \.\/empty could not be/,
    );
    expect(await page.readFolder('empty')).toEqual(new Map());
  });

  it('says that a change is on record when the store fails after it', async () => {
    await page.blockFolder('passes');
    const [exitCode, { stderr, stdout }] = await page.runWithoutAdmin(
      ...['incident', 'open', 'Card payments fail'],
    );
    await page.freeFolder('passes');

    expect(exitCode).toBe(ExitCode.failed);
    expect(stderr).toContain('Do not run this command again, or it is made twice.');
    expect(stderr).toContain('run: stainlex status publish --without-admin --store ./page\n');
    expect(stdout).toMatch(/^It will be at https:\/\/status\.example\.com\/incidents\//);

    const [publishCode, published] = await page.runWithoutAdmin('publish');
    expect([publishCode, published.stderr]).toEqual([ExitCode.success, '']);
    expect(published.stdout).toContain('The page is published to https://status.example.com\n');
    expect((await page.readModel()).events).toHaveLength(1);
    const [, again] = await page.runWithoutAdmin('publish');
    expect(again.stdout).toContain('has every change on record.');
  });
});

describe('stainlex status publish --plain --without-admin (F50, task 1741)', () => {
  it("leaves the team's own CSS, header and footer out while the admin is down", async () => {
    await page.close();
    page = await AbandonedPage.open(undefined, {
      customCss: 'body { display: none; }',
      customHeaderHtml: '<p>Own header</p>',
      customFooterHtml: '<p>Own footer</p>',
    });
    const readFront = async (): Promise<string> =>
      (await page.readFolder()).get('index.html') ?? '';
    const countStyles = (front: string): number => front.split('rel="stylesheet"').length - 1;
    await page.runWithoutAdmin('incident', 'open', 'Card payments fail');
    const styled = await readFront();
    expect([styled.includes('Own header'), countStyles(styled)]).toEqual([true, 2]);

    const [, dryRun] = await page.runWithoutAdmin('publish', '--plain', '--dry-run');
    expect(dryRun.stdout).toContain('Would write index.html');
    expect(await readFront()).toBe(styled);

    const [exitCode, { stderr, stdout }] = await page.runWithoutAdmin('publish', '--plain');
    expect([exitCode, stderr]).toEqual([ExitCode.success, '']);
    const plain = await readFront();
    expect(plain).not.toMatch(/Own (?:header|footer)/);
    expect([plain.includes('Card payments fail'), countStyles(plain)]).toEqual([true, 1]);
    expect(stdout).toContain('without your own CSS, header and footer');
    expect(stdout).toContain('unless you clear those fields under Look and settings');

    // The next change from the laptop does not hide the news again.
    await page.runWithoutAdmin('incident', 'resolve');
    expect(await readFront()).not.toContain('Own header');
  });
});

describe('stainlex status downtime --without-admin (F50, task 1741)', () => {
  const add = ['downtime', 'add', 'Database upgrade', '--component', 'payments-api', '--for', '1h'];

  it('prints the time in three zones before it answers', async () => {
    const [exitCode, { stdout }] = await page.runWithoutAdmin(
      ...[...add, '--start', '2027-01-10T22:00'],
    );

    expect(exitCode).toBe(ExitCode.success);
    const [times, answer] = stdout.split('\n');
    expect(times).toMatch(/^On your clock \([\w/+-]+\): .* 2027, \d\d:\d\d to /);
    expect(times).toMatch(/03:00 UTC.*22:00.* in New York, the page's time\.$/);
    expect(answer).toMatch(/^Published\. Readers see it at https:\/\/status\.example\.com\//);
    expect((await page.readModel()).events).toMatchObject([
      {
        scheduledForMs: Date.parse('2027-01-11T03:00:00.000Z'),
        scheduledUntilMs: Date.parse('2027-01-11T04:00:00.000Z'),
        updates: [
          {
            text: 'We are doing planned work on Payments API, which may be unavailable during this time.',
          },
        ],
      },
    ]);
    expect(stdout).toContain('this downtime does not start or end by itself');
  });

  it('prints the time before anything is written', async () => {
    await page.blockFolder('emergency');
    const [exitCode, { stdout }] = await page.runWithoutAdmin(
      ...[...add, '--start', '2027-01-10T22:00'],
    );
    expect(exitCode).toBe(ExitCode.failed);
    expect(stdout).toMatch(/^On your clock .*\n$/);
  });

  it('refuses a date with two readings, and says how to write each', async () => {
    const before = await page.readFolder();
    const [exitCode, { stderr, stdout }] = await page.runWithoutAdmin(
      ...[...add, '--start', '10/01/2027 22:00'],
    );
    expect([exitCode, stdout]).toEqual([ExitCode.usage, '']);
    expect(stderr).toContain('2027-01-10');
    expect(stderr).toContain('2027-10-01');
    expect(await page.readFolder()).toEqual(before);
  });

  it('moves a downtime, starts it, makes it longer and finishes it', async () => {
    const { event } = await changeAsJson(...add, '--start', '2027-01-10T22:00');
    const id = event?.id ?? '';
    const moved = await changeAsJson('downtime', 'change', id, '--start', '2027-01-12T22:00');
    expect(moved.event).toMatchObject({
      scheduledForMs: Date.parse('2027-01-13T03:00:00.000Z'),
      scheduledUntilMs: Date.parse('2027-01-13T04:00:00.000Z'),
    });
    expect((await changeAsJson('downtime', 'start')).event?.state).toBe('in_progress');
    expect(listShown(await page.readModel())[0]).toBe('under_maintenance');
    const longer = await changeAsJson('downtime', 'change', '--extend', '30m');
    expect(longer.event?.scheduledUntilMs).toBe(Date.parse('2027-01-13T04:30:00.000Z'));
    expect((await changeAsJson('downtime', 'finish')).event?.state).toBe('completed');
    expect(listShown(await page.readModel())[0]).toBe('operational');
  });

  it('calls a downtime off, and starts one now', async () => {
    await changeAsJson(...add, '--start', '10 Jan 22:00');
    expect((await changeAsJson('downtime', 'cancel')).event?.state).toBe('cancelled');
    const running = await changeAsJson(...add, '--start', 'now');
    expect(running.event?.state).toBe('in_progress');
    expect(running.notes.join(' ')).toContain('this downtime does not end by itself');
  });
});

describe('stainlex status component --without-admin (F50, task 1741)', () => {
  it('finds a component by name and lists the near ones', async () => {
    const [exitCode, { stdout }] = await page.runWithoutAdmin(
      ...['component', 'set', 'payments-api', 'degraded'],
    );
    expect(exitCode).toBe(ExitCode.success);
    expect(stdout).toContain('Published. Readers see it at https://status.example.com\n');
    expect(stdout).toContain('  Payments API: Degraded performance\n');

    const before = await page.readFolder();
    const [typoCode, typo] = await page.runWithoutAdmin(
      ...['component', 'set', 'Paymets API', 'major'],
    );
    expect([typoCode, typo.stderr]).toEqual([
      ExitCode.usage,
      'error: The page has no component "Paymets API". It has: Payments API. Nothing was written.\n',
    ]);
    const [, { stderr: none }] = await page.runWithoutAdmin('component', 'set', 'Zzz', 'major');
    expect(none).toContain('It has: Payments API, Webhooks, Merchant dashboard.');
    const [, { stderr: status }] = await page.runWithoutAdmin(
      ...['component', 'set', 'webhooks', 'down'],
    );
    expect(status).toContain('"down" is not a status. The statuses are: major_outage,');
    expect(await page.readFolder()).toEqual(before);
  });

  it('says so when an open incident still says something worse', async () => {
    await changeAsJson('incident', 'open', 'Hooks fail', '--component', 'webhooks=major');
    const [, { stdout }] = await page.runWithoutAdmin(
      'component',
      'set',
      'webhooks',
      'operational',
    );
    expect(stdout).toContain('Webhooks still shows Major outage, because something that is open');
  });

  it('lists the components with what they show', async () => {
    const [exitCode, { stdout }] = await page.runWithoutAdmin('component', 'list');
    expect([exitCode, stdout]).toEqual([
      ExitCode.success,
      'Payments API: Operational\nWebhooks: Operational\nMerchant dashboard: Operational\nThe whole page: All Systems Operational\n',
    ]);
  });
});
