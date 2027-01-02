import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  ComponentStatus,
  createStatusModule,
  type IRestoreFindings,
  type ISiteModel,
  IncidentState,
  type IStatusContentServices,
  type IStatusDatabase,
  type RestoreCatchUpService,
} from '@stainlex/status';
import { InMemoryPublishTarget } from '@stainlex/status/test-support/in-memory-publish-target';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  emergencyValidators,
  type IAdminPage,
  openAdminPage,
  pageComponentIds,
} from '../../../status/src/test-support/emergency-page.spec-support.js';
import {
  type IStop,
  ProcessSwitch,
} from '../../../status/src/test-support/process-switch.spec-support.js';
import {
  CountingRandom,
  describeChange,
} from '../../../status/src/test-support/status-store-fixture.spec-support.js';
import { NodeSqliteStatusDatabase } from './node-sqlite.status-database.js';

const minuteMs = 60_000;
const [payments, webhooks] = pageComponentIds;
const { majorOutage, partialOutage } = ComponentStatus;

/** The admin over a restored database. */
interface IRestoredAdmin {
  content: IStatusContentServices;
  catchUp: RestoreCatchUpService;
  /** Does what the publishing part of the tick does. */
  publish: () => Promise<boolean>;
}

let folder: string;
let databases: NodeSqliteStatusDatabase[];
let target: InMemoryPublishTarget;
let page: IAdminPage;
let changeCount: number;
/** Each admin makes ids of its own, as each start of a server does. */
let adminCount = 0;

/** Opens a database file, which is closed after the test. */
async function openFile(name: string): Promise<NodeSqliteStatusDatabase> {
  const database = await NodeSqliteStatusDatabase.open(join(folder, name), 'create');
  databases.push(database);
  return database;
}

/** Builds the admin over a database, whose every write may be the last. */
function openAdmin(database: IStatusDatabase, stop: IStop | null = null): IRestoredAdmin {
  adminCount += 1;
  const random = new CountingRandom(100 + adminCount);
  const process = new ProcessSwitch(stop);
  const reached = process.wrapTarget(target);
  const statusModule = createStatusModule({ clock: page.clock, random });
  const store = statusModule.createStore(process.wrapDatabase(database));
  const settings = { pageId: 'page', publicUrl: 'https://status.example.com', generator: '9.9.9' };
  const { emergencyFile: isEmergencyFile, siteModel: isSiteModel } = emergencyValidators;
  const pass = statusModule.createPublishPass({
    ...{ store, target: reached, settings, isEmergencyFile },
  });
  const catchUp = statusModule.createRestoreCatchUp({
    ...{ store, target: reached, isSiteModel, isEmergencyFile },
  });
  return {
    content: statusModule.createContentServices(store),
    catchUp,
    publish: async (): Promise<boolean> => {
      const isAllowed = await catchUp.prepare('page');
      if (isAllowed) await pass.publish();
      return isAllowed;
    },
  };
}

/** Puts a backup in the place of the lost database, as `status restore` does. */
async function restore(backup: Uint8Array): Promise<NodeSqliteStatusDatabase> {
  const name = `restored-${String(databases.length)}.sqlite`;
  await writeFile(join(folder, name), backup);
  const database = await openFile(name);
  await database.writeBatch([
    {
      sql: `INSERT INTO publication (pageId, publisherId, publishedRevision, restoredAt) VALUES ('page', 'p', 0, ?1)
  ON CONFLICT (pageId) DO UPDATE SET restoredAt = excluded.restoredAt, takenInAt = NULL`,
      values: [page.clock.nowMs],
    },
    {
      sql: `INSERT INTO change (id, pageId, guard, at, actorKind, action, targetKind, targetId, detailJson)
  VALUES ('restore', 'page', 1, ?1, 'host', 'restore', 'page', 'page', '{"revision":null}')`,
      values: [page.clock.nowMs],
    },
  ]);
  return database;
}

/** @returns the request of the next change, a minute after the one before. */
function next(): { change: ReturnType<typeof describeChange>; seenRevision: null } {
  changeCount += 1;
  page.clock.nowMs += minuteMs;
  return { change: describeChange(`change-${String(changeCount)}`), seenRevision: null };
}

/** Opens an incident about the payments. @returns its id. */
async function openIncident(content: IStatusContentServices, name: string): Promise<string> {
  const { target: opened } = await content.incidents.open(next(), {
    ...{ name, state: IncidentState.investigating, message: `${name}: we are looking.` },
    components: [{ id: payments, status: majorOutage }],
  });
  return opened.id;
}

/** @returns the public model. */
function readModel(): ISiteModel {
  const [key] = [...target.files.keys()].filter((name) => name.startsWith('site/')).slice(-1);
  const manifest = JSON.parse(readText('publish.json')) as { site: string };
  expect(key).toBeDefined();
  return JSON.parse(readText(`site/${manifest.site}.json`)) as ISiteModel;
}

function readText(key: string): string {
  return new TextDecoder().decode(target.files.get(key)?.bytes);
}

/** @returns what must be the same before and after: everything but the edition's own numbers. */
function withoutEdition({ changedAtMs: _, serial: __, ...model }: ISiteModel): object {
  return model;
}

/** Asks what an owner has to decide, for a page that was restored. */
async function readFindings({ catchUp }: IRestoredAdmin): Promise<IRestoreFindings> {
  const findings = await catchUp.readFindings('page');
  if (findings === null) throw new Error('The page is not marked as restored.');
  return findings;
}

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'restore-catch-up-'));
  databases = [];
  changeCount = 0;
  target = new InMemoryPublishTarget();
  page = await openAdminPage(await openFile('status.sqlite'));
});

afterEach(async () => {
  databases.forEach((database) => {
    database.close();
  });
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** Fills a page, takes a backup of it, and goes on until the disk is lost. */
async function loseDisk(): Promise<{ backup: Uint8Array; ids: Record<string, string> }> {
  const [database] = databases;
  if (database === undefined) throw new Error('beforeEach opens the database.');
  const live = openAdmin(database);
  const { content } = live;
  const known = await openIncident(content, 'Known');
  const planned = await content.downtimes.open(next(), {
    ...{ name: 'Upgrade', message: 'We upgrade the database.', state: IncidentState.scheduled },
    componentIds: [webhooks],
    scheduledFor: page.clock.nowMs + 60 * minuteMs,
    scheduledUntil: page.clock.nowMs + 120 * minuteMs,
  });
  await live.publish();
  const backup = await page.database.backUp();

  await content.incidents.update(next(), known, {
    ...{ state: IncidentState.resolved, message: 'It is over.' },
  });
  const fresh = await openIncident(content, 'Fresh');
  await content.incidents.update(next(), fresh, {
    ...{ message: 'Webhooks, too.', components: [{ id: webhooks, status: partialOutage }] },
  });
  await content.downtimes.update(next(), planned.target.id, {
    ...{ state: IncidentState.cancelled, message: 'Not today.' },
  });
  const { target: added } = await content.components.create(next(), { name: 'Reports' });
  await content.components.change(next(), webhooks, { name: 'Event delivery' });
  await content.pageSettings.change(next(), { headline: 'New headline' });
  await live.publish();
  return {
    backup,
    ids: { known, fresh, planned: planned.target.id, added: added.id },
  };
}

describe('RestoreCatchUpService (F50, task 1769)', () => {
  it('takes planned downtime back with its messages off, and names it (task 1805)', async () => {
    const backup = await page.database.backUp();
    const admin = openAdmin(page.database);
    const startMs = page.clock.nowMs + 3 * 60 * minuteMs;
    const { target: planned } = await admin.content.downtimes.open(next(), {
      ...{ name: 'Router change', message: 'Planned.', componentIds: [payments] },
      ...{ scheduledFor: startMs, scheduledUntil: startMs + 60 * minuteMs },
    });
    await admin.publish();

    const restored = openAdmin(await restore(backup));
    await restored.publish();

    const downtime = await restored.content.downtimes.read('page', planned.id);
    expect(downtime?.steps.telling).toEqual({
      ...{ isReminding: false, isTellingStart: false, isTellingEnd: false },
    });
    expect((await readFindings(restored)).silentDowntimes).toEqual([
      { id: planned.id, name: 'Router change' },
    ]);
  });

  it('starts downtime that was moved after the backup at its new time, and names none that was silent before', async () => {
    const admin = openAdmin(page.database);
    const startMs = page.clock.nowMs + 60 * minuteMs;
    const newStartMs = startMs + 24 * 60 * minuteMs;
    const { target: planned } = await admin.content.downtimes.open(next(), {
      ...{ name: 'Upgrade', message: 'Planned.', componentIds: [payments] },
      ...{ isReminding: false, isTellingStart: false, isTellingEnd: false },
      ...{ scheduledFor: startMs, scheduledUntil: startMs + 60 * minuteMs },
    });
    await admin.publish();
    const backup = await page.database.backUp();
    await admin.content.downtimes.change(next(), planned.id, {
      ...{ scheduledFor: newStartMs, scheduledUntil: newStartMs + 60 * minuteMs },
    });
    await admin.publish();

    const database = await restore(backup);
    const restored = openAdmin(database);
    await restored.publish();

    expect((await readFindings(restored)).silentDowntimes).toEqual([]);
    page.clock.nowMs = newStartMs + 1_000;
    const statusModule = createStatusModule({ clock: page.clock, random: new CountingRandom(3) });
    const store = statusModule.createStore(database);
    const { timeSteps } = statusModule.createClockServices(store, {
      isCaughtUp: () => Promise.resolve(true),
    });
    await timeSteps.takeDueSteps('page');
    expect(await restored.content.downtimes.read('page', planned.id)).toMatchObject({
      ...{ state: IncidentState.inProgress, startedAt: newStartMs },
      steps: {
        ...{ start: { dueAt: newStartMs }, claim: { dueAt: newStartMs } },
        end: { dueAt: newStartMs + 60 * minuteMs },
        release: { dueAt: newStartMs + 60 * minuteMs },
      },
    });
  });

  it('brings back incidents published after the backup', async () => {
    const { backup, ids } = await loseDisk();
    const before = readModel();
    page.clock.nowMs += minuteMs;

    const admin = openAdmin(await restore(backup));
    await expect(admin.publish()).resolves.toBe(true);

    const { content } = admin;
    expect(await content.incidents.read('page', ids.known ?? '')).toMatchObject({
      state: IncidentState.resolved,
    });
    expect(await content.incidents.read('page', ids.fresh ?? '')).toMatchObject({
      name: 'Fresh',
      state: IncidentState.investigating,
      updates: [{ body: 'Fresh: we are looking.' }, { body: 'Webhooks, too.' }],
    });
    expect(await content.downtimes.read('page', ids.planned ?? '')).toMatchObject({
      state: IncidentState.cancelled,
    });
    // The page is as it was, but for the short history of the component that the backup did not know.
    const [old, now] = [before, readModel()].map((model) =>
      withoutEdition({
        ...model,
        components: model.components.map((one) => ({ ...one, uptime: null })),
      }),
    );
    expect(now).toEqual(old);
    expect(readModel().components.map(({ uptime }) => uptime?.spans.at(-1)?.status)).toEqual(
      before.components.map(({ uptime }) => uptime?.spans.at(-1)?.status),
    );
  });

  it('brings back a page added after the backup', async () => {
    const [database] = databases;
    if (database === undefined) throw new Error('beforeEach opens the database.');
    const live = openAdmin(database);
    const { linkedPages } = live.content;
    const [bankUrl, mailUrl, mapsUrl, oldUrl] = ['bank', 'mail', 'maps', 'old'].map(
      (name) => `https://${name}.example.com`,
    ) as [string, string, string, string];
    await linkedPages.add(next(), [
      { name: 'Bank', url: bankUrl },
      { name: 'Mail', url: mailUrl },
      { name: 'Gone', url: oldUrl },
    ]);
    const [bank, mail, gone] = (await linkedPages.list('page')).map(({ id }) => id);
    await database.writeBatch([
      {
        sql: `INSERT INTO linkedPageRead (linkedPageId, state, stateSince, readAt, triedAt)
  SELECT id, 'operational', ?1, ?1, ?1 FROM linkedPage`,
        values: [page.clock.nowMs],
      },
    ]);
    await live.publish();
    const backup = await page.database.backUp();

    // Two lines change places in what is unique, and a third one's address goes to a new line.
    await linkedPages.change(next(), bank ?? '', { url: 'https://between.example.com' });
    await linkedPages.change(next(), mail ?? '', { url: bankUrl, groupName: 'Suppliers' });
    await linkedPages.change(next(), bank ?? '', { url: mailUrl });
    await linkedPages.remove(next(), gone ?? '');
    await linkedPages.add(next(), [
      { name: 'Old again', url: oldUrl, logoKey: 'assets/old.png' },
      { name: 'Maps', url: mapsUrl, isRead: false },
    ]);
    const [newest = ''] = (await linkedPages.list('page')).map(({ id }) => id).slice(-1);
    await linkedPages.order(next(), [newest]);
    await live.content.pageSettings.change(next(), { linkedPagesTitle: 'Our suppliers' });
    await live.publish();
    const expected = await linkedPages.list('page');

    const restored = await restore(backup);
    const admin = openAdmin(restored);
    await expect(admin.publish()).resolves.toBe(true);

    expect(await admin.content.linkedPages.list('page')).toEqual(expected);
    const { linkedPages: shown, page: shownPage } = readModel();
    expect(shownPage.linkedPagesTitle).toBe('Our suppliers');
    // What the backup had read of a line was read at its old address.
    expect(await admin.content.linkedPages.listReads('page')).toEqual([]);
    expect(shown.map(({ name, state }) => [name, state])).toEqual([
      ...[
        ['Maps', null],
        ['Bank', 'unknown'],
        ['Mail', 'unknown'],
        ['Old again', 'unknown'],
      ],
    ]);

    await admin.content.linkedPages.remove(next(), newest);
    await admin.publish();
    expect(readModel().linkedPages.map(({ name }) => name)).not.toContain('Maps');
  });

  it('leaves a line alone that was removed and not published yet', async () => {
    const [database] = databases;
    if (database === undefined) throw new Error('beforeEach opens the database.');
    const live = openAdmin(database);
    await live.content.linkedPages.add(next(), [{ name: 'Bank', url: 'bank.example.com' }]);
    await live.publish();
    const [bank] = await live.content.linkedPages.list('page');
    await live.content.linkedPages.remove(next(), bank?.id ?? '');

    const admin = openAdmin(await restore(await page.database.backUp()));
    await admin.publish();

    expect(readModel().linkedPages).toEqual([]);
  });

  it('keeps the time of the last change of the text over a restore', async () => {
    const { backup } = await loseDisk();
    const { changedAtMs } = readModel();
    page.clock.nowMs += 10 * minuteMs;

    await openAdmin(await restore(backup)).publish();

    expect(readModel().changedAtMs).toBe(changedAtMs);
  });

  it('takes back once, and what the team does afterwards stays', async () => {
    const { backup, ids } = await loseDisk();
    const admin = openAdmin(await restore(backup));
    await admin.publish();

    await admin.content.incidents.delete(next(), ids.fresh ?? '');
    const added = await openIncident(admin.content, 'After the restore');
    await expect(admin.publish()).resolves.toBe(true);
    await expect(admin.publish()).resolves.toBe(true);

    const events = readModel().events.map(({ id }) => id);
    expect(events).toContain(added);
    expect(events).not.toContain(ids.fresh);
  });

  it('ends at the same page when it is stopped at any write', async () => {
    const { backup } = await loseDisk();
    const published = new Map(target.files);
    page.clock.nowMs += minuteMs;
    await openAdmin(await restore(backup)).publish();
    const expected = withoutEdition(readModel());

    let isFinished = false;
    for (let atWrite = 1; !isFinished; atWrite += 1) {
      target = new InMemoryPublishTarget();
      published.forEach((file, key) => target.files.set(key, file));
      const database = await restore(backup);
      isFinished = await openAdmin(database, { atWrite, isWritten: atWrite % 2 === 0 })
        .catchUp.prepare('page')
        .then(
          () => true,
          () => false,
        );
      await openAdmin(database).publish();
      expect(withoutEdition(readModel()), `write ${String(atWrite)}`).toEqual(expected);
    }
  });

  it('asks about an incident the page no longer shows', async () => {
    const [database] = databases;
    if (database === undefined) throw new Error('beforeEach opens the database.');
    const live = openAdmin(database);
    const deleted = await openIncident(live.content, 'Deleted since');
    await openIncident(live.content, 'Still there');
    await live.publish();
    const backup = await page.database.backUp();
    await live.content.incidents.delete(next(), deleted);
    await live.content.components.archive(next(), webhooks);
    await live.publish();
    const before = readText('publish.json');
    page.clock.nowMs += minuteMs;

    const restored = await restore(backup);
    const admin = openAdmin(restored);
    await expect(admin.publish()).resolves.toBe(false);
    expect(readText('publish.json')).toBe(before);
    expect(await readFindings(admin)).toEqual({
      incidents: [{ id: deleted, name: 'Deleted since', isDowntime: false }],
      groups: [],
      components: [{ id: webhooks, name: expect.any(String) as string }],
      linkedPages: [],
      ...{ unknownPageCount: 0, ownChanges: [], silentDowntimes: [], lostRecords: [] },
    });

    await admin.content.incidents.delete(next(), deleted);
    await expect(admin.publish()).resolves.toBe(false);
    // The owner lets the component be shown again.
    await restored.writeBatch([{ sql: 'UPDATE publication SET restoredAt = NULL', values: [] }]);
    await expect(admin.publish()).resolves.toBe(true);
    const { components, events } = readModel();
    expect(events.map(({ name }) => name)).toEqual(['Still there']);
    expect(components.map(({ id }) => id)).toContain(webhooks);
  });

  it('asks about a linked page the public page no longer shows', async () => {
    const [database] = databases;
    if (database === undefined) throw new Error('beforeEach opens the database.');
    const live = openAdmin(database);
    await live.content.linkedPages.add(next(), [
      { name: 'Bank', url: 'https://bank.example.com' },
      { name: 'Vendor', url: 'https://vendor.example.com' },
    ]);
    await live.publish();
    const backup = await page.database.backUp();
    const vendor = (await live.content.linkedPages.list('page'))[1]?.id ?? '';
    await live.content.linkedPages.remove(next(), vendor);
    await live.publish();
    const before = readText('publish.json');
    page.clock.nowMs += minuteMs;

    const admin = openAdmin(await restore(backup));
    await expect(admin.publish()).resolves.toBe(false);
    expect(readText('publish.json')).toBe(before);
    expect(await readFindings(admin)).toMatchObject({
      linkedPages: [{ id: vendor, name: 'Vendor' }],
    });

    // What is added after the restore is news, and nobody is asked about it.
    await admin.content.linkedPages.add(next(), [
      { name: 'Mail', url: 'https://mail.example.com' },
      { name: 'Maps', url: 'https://maps.example.com' },
    ]);
    await admin.content.linkedPages.remove(next(), vendor);
    await expect(admin.publish()).resolves.toBe(true);
    expect(readModel().linkedPages.map(({ name }) => name)).toEqual(['Bank', 'Mail', 'Maps']);
  });

  it('asks about no linked page that had not got to the page yet', async () => {
    const [database] = databases;
    if (database === undefined) throw new Error('beforeEach opens the database.');
    const live = openAdmin(database);
    await live.publish();
    await live.content.linkedPages.add(next(), [
      { name: 'Bank', url: 'https://bank.example.com' },
      { name: 'Mail', url: 'https://mail.example.com' },
    ]);

    const admin = openAdmin(await restore(await page.database.backUp()));

    await expect(admin.publish()).resolves.toBe(true);
    expect(readModel().linkedPages).toHaveLength(2);
  });

  it('keeps a list that comes back within its hundred lines', async () => {
    const [database] = databases;
    if (database === undefined) throw new Error('beforeEach opens the database.');
    const live = openAdmin(database);
    const { linkedPages } = live.content;
    const toLines = (word: string, count: number): Array<{ name: string; url: string }> =>
      Array.from({ length: count }, (_, index) => {
        const name = `${word}-${String(index)}`;
        return { name, url: `https://${name}.example.com` };
      });
    await linkedPages.add(next(), toLines('old', 60));
    await live.publish();
    const backup = await page.database.backUp();
    for (const { id } of (await linkedPages.list('page')).slice(10)) {
      await linkedPages.remove(next(), id);
    }
    await linkedPages.add(next(), toLines('new', 80));
    await live.publish();
    const shown = readModel().linkedPages.map(({ id }) => id);

    const admin = openAdmin(await restore(backup));
    await expect(admin.publish()).resolves.toBe(false);

    const lines = await admin.content.linkedPages.list('page');
    expect(lines).toHaveLength(100);
    expect(lines.map(({ id }) => id)).toEqual(expect.arrayContaining(shown));
    expect(await readFindings(admin)).toMatchObject({
      linkedPages: toLines('old', 20)
        .slice(10)
        .map(({ name }) => ({ name })),
    });
  });

  it('knows an incident that had not got to the page yet from one that was deleted', async () => {
    const [database] = databases;
    if (database === undefined) throw new Error('beforeEach opens the database.');
    const live = openAdmin(database);
    await live.publish();
    // Publishing fails from here on, until the disk is lost.
    const unpublished = await openIncident(live.content, 'Never got there');
    await live.content.pageSettings.change(next(), { headline: 'Neither did this' });

    const admin = openAdmin(await restore(await page.database.backUp()));
    await expect(admin.publish()).resolves.toBe(true);

    expect(readModel().events.map(({ id }) => id)).toEqual([unpublished]);
    expect(readModel().page.headline).toBe('Neither did this');
  });

  it('starts no restore after ordinary CLI writes', async () => {
    const { backup } = await loseDisk();
    // Somebody copied an old volume by hand: the page is ahead, as it is after writes without the admin, and there is no mark.
    await writeFile(join(folder, 'copied.sqlite'), backup);
    const copied = await openFile('copied.sqlite');
    const before = await copied.readAll({ sql: 'SELECT id FROM incident', values: [] });
    const admin = openAdmin(copied);

    await expect(admin.catchUp.prepare('page')).resolves.toBe(true);

    await expect(admin.catchUp.readFindings('page')).resolves.toBeNull();
    await expect(copied.readAll({ sql: 'SELECT id FROM incident', values: [] })).resolves.toEqual(
      before,
    );
  });

  it('refuses the store of another page, and publishes to an empty one', async () => {
    const { backup } = await loseDisk();
    const manifest = JSON.parse(readText('publish.json')) as { site: string };
    const file = target.files.get(`site/${manifest.site}.json`);
    if (file === undefined) throw new Error('The page is published.');
    const model = readModel();
    const other = { ...model, page: { ...model.page, id: 'another', name: 'Another page' } };
    file.bytes = new TextEncoder().encode(JSON.stringify(other));
    const database = await restore(backup);
    await expect(openAdmin(database).publish()).rejects.toMatchObject({
      code: 'statusOtherPagePublished',
      message: expect.stringContaining('"Another page"') as string,
    });

    target = new InMemoryPublishTarget();
    await expect(openAdmin(database).publish()).resolves.toBe(true);
    expect(readModel().events.length).toBeGreaterThan(0);
  });

  it('brings back a postmortem of after the backup, and keeps the one that the page hides', async () => {
    const [database] = databases;
    if (database === undefined) throw new Error('beforeEach opens the database.');
    const live = openAdmin(database);
    const { incidents, postmortems } = live.content;
    const [over, reopened] = [
      await openIncident(live.content, 'Over'),
      await openIncident(live.content, 'Open again'),
    ];
    const say = (id: string, state: IncidentState): Promise<unknown> =>
      incidents.update(next(), id, { state, message: `It is ${state}.` });
    for (const id of [over, reopened]) await say(id, IncidentState.resolved);
    await postmortems.publish(next(), reopened, 'Known to the backup.');
    await live.publish();
    const backup = await page.database.backUp();
    await postmortems.publish(next(), over, 'Written later.');
    const written = await postmortems.read('page', over);
    await say(reopened, IncidentState.investigating);
    await live.publish();

    const restored = openAdmin(await restore(backup));
    await restored.publish();
    expect(await restored.content.postmortems.read('page', over)).toEqual(written);
    expect(readModel().events.map(({ name, postmortem }) => [name, postmortem?.text])).toEqual(
      expect.arrayContaining([
        ['Over', 'Written later.'],
        ['Open again', undefined],
      ]),
    );
    const kept = await restored.content.postmortems.read('page', reopened);
    expect(kept?.text).toBe('Known to the backup.');
  });

  it('does not bring back a postmortem that was taken back after the backup', async () => {
    const [database] = databases;
    if (database === undefined) throw new Error('beforeEach opens the database.');
    const live = openAdmin(database);
    const { incidents, postmortems } = live.content;
    const id = await openIncident(live.content, 'Over');
    await incidents.update(next(), id, { state: IncidentState.resolved, message: 'It is over.' });
    await postmortems.publish(next(), id, 'Too much was said.');
    await live.publish();
    const backup = await page.database.backUp();
    await postmortems.withdraw(next(), id);
    await live.publish();

    const restored = openAdmin(await restore(backup));
    await restored.publish();
    expect(await restored.content.postmortems.read('page', id)).toBeNull();
    const files = [...target.files.values()].map(({ bytes }) => new TextDecoder().decode(bytes));
    expect(files.filter((file) => file.includes('Too much was said.'))).toEqual([]);
  });
});

describe('downtime that the backup has (F50, the proof of M25)', () => {
  it.each([
    ['as it was', null, 0],
    ['with an update since', 'Nothing has changed.', 0],
    ['moved since', null, 30],
  ])(
    'reminds of downtime that the backup has, and tells of its start and end: %s',
    async (_name, message, movedByMinutes) => {
      const admin = openAdmin(page.database);
      const plannedMs = page.clock.nowMs + 180 * minuteMs;
      const { target: planned } = await admin.content.downtimes.open(next(), {
        ...{ name: 'Upgrade', message: 'Planned.', componentIds: [payments] },
        ...{ scheduledFor: plannedMs, scheduledUntil: plannedMs + 60 * minuteMs },
        isTellingWanted: false,
      });
      await admin.publish();
      const backup = await page.database.backUp();
      const startMs = plannedMs + movedByMinutes * minuteMs;
      if (message !== null) {
        await admin.content.downtimes.update(next(), planned.id, { message });
      }
      if (movedByMinutes > 0) {
        await admin.content.downtimes.change(next(), planned.id, {
          ...{ scheduledFor: startMs, scheduledUntil: startMs + 60 * minuteMs },
        });
      }
      await admin.publish();

      const database = await restore(backup);
      const restored = openAdmin(database);
      await restored.publish();
      expect((await restored.content.downtimes.read('page', planned.id))?.steps.telling).toEqual({
        ...{ isReminding: true, isTellingStart: true, isTellingEnd: true },
      });
      expect((await readFindings(restored)).silentDowntimes).toEqual([]);

      const statusModule = createStatusModule({ clock: page.clock, random: new CountingRandom(3) });
      const { downtimeReminders, timeSteps } = statusModule.createClockServices(
        statusModule.createStore(database),
        { isCaughtUp: () => Promise.resolve(true) },
      );
      const told: string[] = [];
      for (const minute of [-61, -60, -1, 0, 59, 60]) {
        page.clock.nowMs = startMs + minute * minuteMs;
        await timeSteps.takeDueSteps('page');
        await downtimeReminders.remindDue('page');
        const rows = await database.readAll<{ kind: string }>({
          sql: 'SELECT kind FROM notice WHERE subjectId = ?1 AND createdAt = ?2',
          values: [planned.id, page.clock.nowMs],
        });
        told.push(...rows.map(({ kind }) => `${kind} at ${String(minute)}`));
      }
      expect(told).toEqual(['reminder at -60', 'update at 0', 'update at 60']);
    },
  );
});
