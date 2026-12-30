import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { cliResultSchemaVersion } from '@stainlex/core';
import { IncidentState, type IPublishManifest } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import type { IStatusChangeJsonReport } from '../interfaces/i-status-change-json-report.js';
import type { IStatusDraftChangeJsonReport } from '../interfaces/i-status-draft-json-report.js';
import type { IStatusErrorJsonReport } from '../interfaces/i-status-error-json-report.js';
import type { IStatusIncidentListJsonReport } from '../interfaces/i-status-incident-json-report.js';
import { ServedPage } from './status-admin.spec-support.js';

let page: ServedPage;

/** Runs a command that must work, and reads its JSON document. */
async function runAsJson<T = IStatusChangeJsonReport>(...args: readonly string[]): Promise<T> {
  const { exitCode, stderr, stdout } = await page.run([...args, '--format', 'json']);
  // The document of a refusal is in the message of a failed test.
  expect([args, exitCode, stderr], stdout).toEqual([args, ExitCode.success, '']);
  return JSON.parse(stdout) as T;
}

/** Runs a command that must fail, and reads its JSON document. */
async function failAsJson(...args: readonly string[]): Promise<[ExitCode, IStatusErrorJsonReport]> {
  const { exitCode, stderr, stdout } = await page.run([...args, '--format', 'json']);
  expect([args, stderr]).toEqual([args, '']);
  return [exitCode, JSON.parse(stdout) as IStatusErrorJsonReport];
}

beforeEach(async () => {
  page = await ServedPage.open();
});

afterEach(async () => {
  await page.close();
});

describe('the everyday commands through the admin (F50, task 1762)', () => {
  it('opens, updates and resolves an incident, and lists and shows it', async () => {
    const opened = await runAsJson(
      ...['incident', 'open', 'Card payments fail', '--component', 'payments-api=major'],
    );
    const id = opened.event?.id ?? '';
    expect(opened).toMatchObject({
      ...{ schemaVersion: cliResultSchemaVersion, storeAddress: null, isRecorded: true },
      ...{ adminAddress: page.adminAddress, isPublished: false, result: null, error: null },
      ...{ publicAddress: `https://status.example.com/incidents/${id}`, plannedKeys: null },
      change: { action: 'openIncident', incidentId: id },
      event: { state: 'investigating', updates: [{ text: 'We are looking into this.' }] },
      components: [{ name: 'Payments API', shownStatus: 'major_outage' }],
    });

    const update = await page.run(['incident', 'update', '--state', 'identified']);
    expect([update.exitCode, update.stderr]).toEqual([ExitCode.success, '']);
    expect(update.stdout).toBe(
      `Saved. The admin publishes it now, and readers see it at https://status.example.com/incidents/${id}
  Card payments fail: Identified
  We know what is wrong.
  Payments API: Major outage
  Impact: Critical
  The whole page: Partial System Outage
Nobody was emailed: this version of stainlex does not email subscribers yet.
Next:
  stainlex status incident update ${id} --message "What readers should know now"
  stainlex status incident resolve ${id}
`,
    );
    const { incidents } = await runAsJson<IStatusIncidentListJsonReport>('incident', 'list');
    expect(incidents).toMatchObject([{ id, state: 'identified' }]);
    const resolved = await runAsJson('incident', 'resolve', opened.publicAddress, '--tell', 'none');
    expect(resolved).toMatchObject({
      event: { state: 'resolved' },
      components: [{ shownStatus: 'operational' }],
    });
    const { stdout: shown } = await page.run(['incident', 'show', id]);
    expect(shown).toContain('Card payments fail: Resolved, ');
    expect(shown).toMatch(/UTC {2}Resolved\n.*\n.*UTC {2}Identified\n {2}We know what is wrong\./);
    const incident = await page.withContent(({ incidents: services }) => services.read('acme', id));
    expect(incident?.updates.map(({ isTellingWanted }) => isTellingWanted)).toEqual([
      ...[true, true, false],
    ]);
    expect(incident?.updates.find(({ state }) => state === IncidentState.resolved)?.body).toBe(
      'This is resolved. The problem with Payments API is over.',
    );
  });

  it('says after a change that the server publishes nothing from an old copy of the database', async () => {
    const path = join(page.folder, 'page', 'publish.json');
    const manifest = await vi.waitFor(
      async () => JSON.parse(await readFile(path, 'utf8')) as IPublishManifest,
      60_000,
    );
    await writeFile(path, JSON.stringify({ ...manifest, adminChangeMark: 'ofanotherone' }));
    await runAsJson('component', 'set', 'webhooks', 'degraded');
    // The server finds out when it wants to publish this.
    await vi.waitFor(async () => {
      expect(await page.readBehindSince()).not.toBeNull();
    }, 60_000);

    const told = 'Saved, but readers do not see it';
    const opened = await page.run(['incident', 'open', 'Card payments fail']);
    expect(opened.exitCode).toBe(ExitCode.success);
    expect(opened.stdout).toContain(told);
    expect(opened.stdout).toContain('stainlex status restore');
    expect(opened.stdout).not.toContain('The admin publishes it now');
    const { notes } = await runAsJson('incident', 'resolve');
    expect(notes[0]).toContain(told);
    const draftId = await page.addDraft('Checks fail');
    expect((await page.run(['draft', 'publish', draftId])).stdout).toContain(told);
  });

  it('plans, moves, starts, finishes and cancels a downtime, and sets a component', async () => {
    const add = ['downtime', 'add', 'Database upgrade', '--component', 'webhooks', '--for', '1h'];
    const planned = await runAsJson(...add, '--start', '2040-01-10T22:00');
    expect(planned.readBack.join(' ')).toContain('New York');
    expect(planned.event).toMatchObject({
      ...{ state: 'scheduled', scheduledForMs: Date.parse('2040-01-11T03:00:00.000Z') },
      scheduledUntilMs: Date.parse('2040-01-11T04:00:00.000Z'),
    });
    const moved = await runAsJson('downtime', 'change', '--extend', '30m');
    expect(moved.event?.scheduledUntilMs).toBe(Date.parse('2040-01-11T04:30:00.000Z'));
    expect((await runAsJson('downtime', 'start')).components).toMatchObject([
      { name: 'Webhooks', shownStatus: 'under_maintenance' },
    ]);
    expect((await runAsJson('downtime', 'finish')).event?.state).toBe('completed');
    expect((await runAsJson(...add, '--start', 'now')).event?.state).toBe('in_progress');
    expect((await runAsJson('downtime', 'finish')).event?.state).toBe('completed');
    await runAsJson(...add, '--start', '2040-01-10T22:00');
    expect((await runAsJson('downtime', 'cancel')).event?.state).toBe('cancelled');

    const set = await page.run(['component', 'set', 'webhooks', 'degraded']);
    expect(set.stdout).toContain('  Webhooks: Degraded performance\n');
    const { stdout } = await page.run(['component', 'list']);
    expect(stdout).toMatch(
      /^Payments API: Operational\nWebhooks: Degraded performance\nMerchant dashboard: Operational\nThe whole page: /,
    );
  });

  it('sends one change id however often it retries', async () => {
    page.faults.set('POST', ['loseAnswer', 'loseRequest']);
    const opened = await runAsJson('incident', 'open', 'Card payments fail');
    const ids = page.seen.flatMap(({ changeId }) => (changeId === undefined ? [] : [changeId]));
    expect(ids).toEqual([opened.change.id, opened.change.id, opened.change.id]);
    expect((await page.countRows()).incidents).toBe(1);

    page.faults.set('PATCH', ['loseAnswer']);
    await runAsJson('incident', 'resolve');
    await runAsJson(
      'downtime',
      'add',
      'Upgrade',
      '--component',
      'webhooks',
      '--start',
      'now',
      '--for',
      '1h',
    );
    page.faults.set('PATCH', ['loseAnswer']);
    const finished = await runAsJson('downtime', 'finish');
    expect(finished.event).toMatchObject({ state: 'completed' });
    page.faults.set('PATCH', ['loseAnswer']);
    await runAsJson('component', 'set', 'webhooks', 'degraded');
    // Three components were made before, and then five changes.
    expect(await page.countRows()).toEqual({ incidents: 2, changes: 8 });
  });

  it('writes nothing with --dry-run', async () => {
    const draftId = await page.addDraft('Checks fail');
    await runAsJson('incident', 'open', 'Card payments fail');
    await runAsJson(
      'downtime',
      'add',
      'Upgrade',
      '--component',
      'webhooks',
      '--start',
      '2040-01-01T10:00',
      '--for',
      '1h',
    );
    const before = await page.countRows();
    page.seen.length = 0;
    const backfill = ['incident', 'open', 'Old', '--backfill', '--started-at', '2026-01-01T10:00'];
    const commands = [
      ['incident', 'open', 'Exports are late', '--component', 'webhooks=partial'],
      backfill,
      ['incident', 'update', '--message', 'Still looking.'],
      ['incident', 'resolve'],
      [
        'downtime',
        'add',
        'Second',
        '--message',
        'Work.',
        '--start',
        '2040-02-01T10:00',
        '--for',
        '1h',
      ],
      ['downtime', 'change', '--extend', '1h'],
      ...['start', 'cancel'].map((verb) => ['downtime', verb]),
      ['component', 'set', 'webhooks', 'major'],
      ['draft', 'publish', draftId, '--component', 'webhooks=major'],
      ['draft', 'dismiss'],
    ];
    for (const args of commands) {
      const { exitCode, stderr, stdout } = await page.run([...args, '--dry-run']);
      expect([args, exitCode, stderr]).toEqual([args, ExitCode.success, '']);
      expect(stdout).toContain('Nothing was written. ');
    }
    expect(page.seen.map(({ method }) => method).filter((method) => method !== 'GET')).toEqual([]);
    expect(await page.countRows()).toEqual(before);

    expect(await runAsJson('incident', 'resolve', '--dry-run')).toMatchObject({
      ...{ isRecorded: false, plannedKeys: [], notes: [], event: { state: 'resolved' } },
    });
    expect((await runAsJson(...backfill, '--dry-run')).event).toMatchObject({
      ...{ state: 'resolved', resolvedAtMs: Date.parse('2026-01-01T15:00:00.000Z') },
    });
  });

  it('records a past incident with --backfill', async () => {
    const past = ['incident', 'open', 'Card payments failed', '--backfill'];
    const recorded = await runAsJson(...past, '--started-at', '2026-12-01T10:00');
    expect(recorded.event).toMatchObject({
      ...{ state: 'resolved', startedAtMs: Date.parse('2026-12-01T15:00:00.000Z') },
      updates: [{ state: 'resolved' }],
    });
    const refused = [
      [past, 'Say when the past incident was with --started-at.'],
      [[...past, '--started-at', '00:00', '--state', 'identified'], 'Leave --state out.'],
      [[...past, '--started-at', '00:00', '--without-admin'], 'Leave --without-admin out.'],
    ] as const;
    // The last one reads the published page, which must be there.
    await vi.waitFor(async () => {
      expect((await page.readFolder('page')).has('publish.json')).toBe(true);
    }, 60_000);
    for (const [args, words] of refused) {
      const { exitCode, stderr } = await page.run(args);
      expect(stderr).toContain(words);
      expect(exitCode).toBe(ExitCode.usage);
    }
  });

  it('lists the drafts, publishes one and dismisses one', async () => {
    const first = await page.addDraft('Webhooks fail');
    expect((await page.run(['draft', 'list'])).stdout).toBe(
      `${first}  Webhooks fail\n    The check cannot reach it.\n`,
    );
    const published = await runAsJson<IStatusDraftChangeJsonReport>(
      ...['draft', 'publish', '--component', 'webhooks=major outage', '--state', 'identified'],
    );
    expect(published).toMatchObject({
      ...{ isRecorded: true, publicAddress: `https://status.example.com/incidents/${first}` },
      incident: { status: 'identified', components: [{ status: 'major_outage' }] },
    });
    const [exitCode, { error }] = await failAsJson('draft', 'dismiss');
    expect([exitCode, error.message]).toEqual([
      ExitCode.usage,
      'Name the draft by its id. No draft is waiting. Nothing was written.',
    ]);
    const second = await page.addDraft('Exports fail');
    const { stdout } = await page.run(['draft', 'dismiss', second]);
    expect(stdout).toContain('Dismissed. Readers see nothing of it');
    expect((await page.run(['draft', 'list'])).stdout).toBe('No draft is waiting.\n');
  });

  it('prints JSON for every command and error', async () => {
    const draftId = await page.addDraft('Checks fail');
    const commands = [
      ['incident', 'open', 'Card payments fail'],
      ...['list', 'show', 'resolve'].map((verb) => ['incident', verb]),
      [
        'downtime',
        'add',
        'Upgrade',
        '--component',
        'webhooks',
        '--start',
        '2040-01-01T10:00',
        '--for',
        '1h',
      ],
      ['downtime', 'change', '--message', 'x'],
      ...['start', 'finish'].map((verb) => ['downtime', verb]),
      ['component', 'set', 'webhooks', 'major'],
      ['component', 'list'],
      ['draft', 'list'],
      ['draft', 'publish', draftId],
      ['incident', 'update', '--message', 'x'],
      ['preview', '--out', 'looked-at'],
    ];
    for (const args of commands) {
      const report = await runAsJson<{ schemaVersion: number }>(...args);
      expect([args, report.schemaVersion]).toEqual([args, cliResultSchemaVersion]);
    }
    const refused: ReadonlyArray<readonly [readonly string[], number, string]> = [
      [['incident', 'resolve', 'nosuchid0000'], 2, 'statusCommandRefused'],
      [['incident', 'open', 'x', '--tell', 'bob'], 2, 'statusCommandRefused'],
      [['component', 'set', 'webhooks', 'major', '--tell', 'none'], 2, 'statusCommandRefused'],
      [['incident', 'open', 'x', '--drill'], 2, 'statusCommandRefused'],
      [['component', 'list', '--store', './page'], 2, 'statusCommandRefused'],
      [['incident', 'open', 'x', '--admin', 'ftp://x'], 2, 'statusAdminAddressRefused'],
      [['incident', 'open', ' '], 1, 'statusAdminRefused'],
      [['draft', 'publish'], 2, 'statusCommandRefused'],
      [['preview', '--out', 'page'], 2, 'previewFolderRefused'],
      [
        ['incident', 'open', 'x', '--without-admin', '--store', './none'],
        1,
        'statusPageUnreadable',
      ],
    ];
    for (const [args, code, name] of refused) {
      const [exitCode, { error, schemaVersion }] = await failAsJson(...args);
      expect([args, exitCode, error.code, error.exitCode, schemaVersion]).toEqual([
        ...[args, code, name, code, cliResultSchemaVersion],
      ]);
    }
  });

  it('previews through the admin the files it would publish', async () => {
    await vi.waitFor(async () => {
      expect((await page.readFolder('page')).has('publish.json')).toBe(true);
    }, 60_000);
    const { exitCode, stderr, stdout } = await page.run(['preview', '--out', 'looked-at']);
    expect([exitCode, stderr]).toEqual([ExitCode.success, '']);
    expect(stdout).toMatch(/^The page is in .*looked-at\. Nothing was published\.\n$/);
    const published = await page.readFolder('page');
    const preview = await page.readFolder('looked-at');
    const listKeys = (files: ReadonlyMap<string, string>): string[] =>
      [...files.keys()].filter((key) => !key.startsWith('site/')).sort();
    expect(listKeys(preview)).toEqual(listKeys(published));
    const assets = listKeys(published).filter((key) => key.startsWith('assets/'));
    expect(assets.length).toBeGreaterThan(0);
    for (const key of assets) expect(preview.get(key)).toBe(published.get(key));

    // Brought up to date: the page of an incident that is deleted since is gone.
    const { event } = await runAsJson('incident', 'open', 'A mistake');
    const id = event?.id ?? '';
    await page.run(['preview', '--out', 'looked-at']);
    expect((await page.readFolder('looked-at')).has(`incidents/${id}/index.html`)).toBe(true);
    await page.deleteIncident(id);
    await page.run(['preview', '--out', 'looked-at']);
    expect((await page.readFolder('looked-at')).has(`incidents/${id}/index.html`)).toBe(false);
  });
});
