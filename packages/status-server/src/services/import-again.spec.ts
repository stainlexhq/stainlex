import {
  ChangeActorKind,
  ComponentStatus,
  createStatusModule,
  type IContentRequest,
  IncidentState,
  type IStatusReader,
} from '@stainlex/status';
import { SettableGate } from '@stainlex/status/test-support/status-clock-fixture';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ImportSource } from '../enums/import-source.enum.js';
import { createPeople, ImportWorld } from '../test-support/import-world.spec-support.js';
import {
  findComponent,
  findEvent,
  readAccountWith,
} from '../test-support/statuspage-events.spec-support.js';
import {
  type IStandInAccount,
  readRecordedAccount,
} from '../test-support/statuspage-stand-in.spec-support.js';

const [minuteMs, hourMs] = [60_000, 3_600_000];
const dayMs = 24 * hourMs;

/** Everything an import may write, and what must stay as it is when it writes nothing. */
const tables = [
  ...['page', 'change', 'componentGroup', 'component', 'componentClaim', 'componentStatusSpan'],
  ...['componentDay', 'incident', 'incidentUpdate', 'incidentComponent', 'template', 'importedRow'],
  ...['subscriber', 'subscriberComponent', 'suppression'],
];

let world: ImportWorld;

beforeEach(async () => {
  world = await ImportWorld.open();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await world.close();
});

/** Starts again with an empty database and another account. */
async function openWith(account: IStandInAccount): Promise<void> {
  await world.close();
  world = await ImportWorld.open(account);
}

/** @returns a request of a member. */
function ask(id: string): IContentRequest {
  const actor = { kind: ChangeActorKind.member, id: 'anna' };
  return { seenRevision: null, change: { id, pageId: world.statuspage.account.page.id, actor } };
}

function getReader(): IStatusReader {
  return world.access.server.store.reader;
}

/** @returns every row of some tables, but for the columns that are left out. */
async function readTables(
  names: readonly string[] = tables,
  leftOut: readonly string[] = [],
): Promise<Record<string, string[]>> {
  const entries = await Promise.all(
    names.map(async (table) => {
      const rows = await getReader().readAll<object>({
        sql: `SELECT * FROM "${table}"`,
        values: [],
      });
      const texts = rows.map((row) =>
        JSON.stringify(Object.entries(row).filter(([column]) => !leftOut.includes(column))),
      );
      return [table, texts.toSorted()] as const;
    }),
  );
  return Object.fromEntries(entries);
}

/** @returns the names of what somebody changed here, with what is said of each. */
function listKept(problems: ReadonlyArray<{ name: string; text: string }>): string[][] {
  return problems
    .filter(({ text }) => text.includes('here'))
    .filter(({ text }) => text.includes('stay'))
    .map(({ name, text }) => [name, text]);
}

/** Imports until a batch at which the server stops: before it is written, or after it and before anybody hears of it. */
async function stopImport(place: number, isWritten: boolean): Promise<void> {
  const { contentWrites } = world.access.server.store;
  const write = contentWrites.write.bind(contentWrites);
  let count = 0;
  const stopping = vi.spyOn(contentWrites, 'write').mockImplementation(async (one) => {
    const isStop = count === place;
    count += 1;
    if (isStop && !isWritten) throw new Error('stopped');
    const record = await write(one);
    if (isStop) throw new Error('stopped');
    return record;
  });
  await expect(world.importAll()).rejects.toThrow('stopped');
  stopping.mockRestore();
}

/** The recorded account with something of every kind, changed at Statuspage since the first import. */
function changeAtStatuspage({ incidents, ...account }: IStandInAccount): void {
  account.page.name = 'Larkmoor Payments';
  account.page.page_description = 'Said later.';
  account.page.hidden_from_search = false;
  const [group] = account.groups;
  const [template] = account.templates;
  if (group === undefined || template === undefined) throw new Error('The account has too little.');
  group.name = 'API, renamed';
  Object.assign(findComponent({ ...account, incidents }, 'component001'), {
    ...{ name: 'Payments, renamed', position: 77, status: 'major_outage' },
    updated_at: '2026-12-31T08:00:00Z',
  });
  template.title = 'Said better';
  account.downtime.set('component001/2026-12-30', 99);
  const open = findEvent({ ...account, incidents }, 'incident0005');
  const [newest] = open.incident_updates;
  if (newest === undefined) throw new Error('The incident has no update.');
  open.status = 'resolved';
  open.resolved_at = '2026-12-31T08:30:00Z';
  open.incident_updates.unshift({
    ...{ ...newest, id: 'updatelast01', status: 'resolved', body: 'Over.' },
    ...{ created_at: '2026-12-31T08:30:00Z', display_at: '2026-12-31T08:30:00Z' },
  });
}

/** Does something just before a batch of components is written, after the import has looked. */
function interfereOnce(action: string, interfere: () => Promise<unknown>): void {
  const { contentWrites } = world.access.server.store;
  const write = contentWrites.write.bind(contentWrites);
  let isDone = false;
  vi.spyOn(contentWrites, 'write').mockImplementation(async (one) => {
    if (one.change.action === action && !isDone) {
      isDone = true;
      await interfere();
    }
    return write(one);
  });
}

describe('importing again (F50, task 1807)', () => {
  it('changes nothing on a third run', async () => {
    world.statuspage.account.page.hidden_from_search = true;
    await world.importAll();
    world.access.clock.advance(dayMs);
    changeAtStatuspage(world.statuspage.account);
    await world.importAll();
    const before = await readTables();
    world.access.clock.advance(hourMs);

    const problems = await world.importAll();

    expect(await readTables()).toEqual(before);
    expect(listKept(problems)).toEqual([]);
  });

  it('refreshes a row nobody touched', async () => {
    world.statuspage.account.page.hidden_from_search = true;
    await world.importAll();
    changeAtStatuspage(world.statuspage.account);

    const problems = await world.importAll();

    expect(listKept(problems)).toEqual([]);
    const { contents, statuspage } = world;
    const { id: pageId } = statuspage.account.page;
    expect(await contents.pageSettings.read(pageId)).toMatchObject({
      ...{ name: 'Larkmoor Payments', description: 'Said later.', isHiddenFromSearch: false },
    });
    expect((await contents.componentGroups.list(pageId))[0]?.name).toBe('API, renamed');
    const components = await contents.components.list(pageId);
    expect(components.find(({ id }) => id === 'component001')).toMatchObject({
      ...{ name: 'Payments, renamed', position: 77, ownStatus: ComponentStatus.majorOutage },
    });
    expect(await contents.incidents.read(pageId, 'incident0005')).toMatchObject({
      ...{ state: IncidentState.resolved, resolvedAt: Date.parse('2026-12-31T08:30:00Z') },
    });
    const [template] = statuspage.account.templates;
    const templates = await contents.templates.list(pageId);
    expect(templates.find(({ id }) => id === template?.id)?.title).toBe('Said better');
    const [day] = await getReader().readAll<object>({
      sql: "SELECT majorSeconds FROM componentDay WHERE componentId = 'component001' AND day = '2026-12-30'",
      values: [],
    });
    expect(day).toEqual({ majorSeconds: 99 });
    // It is down since Statuspage said so, and worked before.
    const { spans } = (await world.findPublicComponent('component001')).uptime ?? {};
    expect(spans?.at(-1)).toMatchObject({ startedAtMs: Date.parse('2026-12-31T08:00:00Z') });
  });

  it('keeps an edit made here and names it', async () => {
    await world.importAll();
    const { contents, statuspage } = world;
    const { id: pageId } = statuspage.account.page;
    const [group] = statuspage.account.groups;
    const [template] = statuspage.account.templates;
    await contents.pageSettings.change(ask('page'), {
      name: 'Named here',
      links: [{ label: 'Terms', url: 'https://example.com/terms' }],
    });
    await contents.componentGroups.change(ask('group'), group?.id ?? '', { name: 'Group here' });
    await contents.components.change(ask('component'), 'component001', { name: 'Payments here' });
    await contents.templates.change(ask('template'), template?.id ?? '', { title: 'Title here' });
    await contents.incidents.update(ask('incident'), 'incident0005', {
      ...{ state: IncidentState.monitoring, message: 'Said here.' },
    });
    changeAtStatuspage(statuspage.account);
    statuspage.account.page.url = 'https://example.com/later';
    const incidentName = findEvent(statuspage.account, 'incident0005').name;

    const kept = listKept(await world.importAll());

    expect(kept.map(([name]) => name).toSorted()).toEqual(
      [
        ...['Name', 'Links', 'API, renamed', 'Payments, renamed'],
        ...[template?.name ?? '', incidentName],
      ].toSorted(),
    );
    const settings = await contents.pageSettings.read(pageId);
    // One edit holds what it is about, and nothing beside it.
    expect(settings).toMatchObject({ name: 'Named here', description: 'Said later.' });
    expect(settings.links.map(({ label }) => label)).toEqual(['Terms']);
    expect((await contents.componentGroups.list(pageId))[0]?.name).toBe('Group here');
    const components = await contents.components.list(pageId);
    // Somebody named it here. That it is down now is still taken from Statuspage, and so is its place.
    expect(components.find(({ id }) => id === 'component001')).toMatchObject({
      ...{ name: 'Payments here', position: 77, ownStatus: ComponentStatus.majorOutage },
    });
    const templates = await contents.templates.list(pageId);
    expect(templates.find(({ id }) => id === template?.id)?.title).toBe('Title here');
    const incident = await contents.incidents.read(pageId, 'incident0005');
    expect(incident?.state).toBe(IncidentState.monitoring);
    expect(incident?.updates.map(({ body }) => body)).toContain('Said here.');
  });

  it('keeps the order and the status that were set here', async () => {
    await world.importAll();
    const { contents } = world;
    const { id: pageId } = world.statuspage.account.page;
    const own = (await contents.components.list(pageId)).filter(({ groupId }) => groupId === null);
    const ids = own.map(({ id }) => id).toReversed();
    await contents.componentOrder.order(ask('order'), null, ids);
    await contents.components.change(ask('status'), 'component003', {
      ownStatus: ComponentStatus.degradedPerformance,
    });
    const model = findComponent(world.statuspage.account, 'component003');
    Object.assign(model, { name: 'Named later', description: 'Described later.' });

    const kept = listKept(await world.importAll());

    const present = await contents.components.list(pageId);
    expect(
      present
        .filter(({ groupId }) => groupId === null)
        .toSorted((a, b) => a.position - b.position)
        .map(({ id }) => id),
    ).toEqual(ids);
    expect(present.find(({ id }) => id === 'component003')).toMatchObject({
      ...{ name: 'Named later', ownStatus: ComponentStatus.degradedPerformance },
    });
    expect(kept.filter(([name]) => name === 'Named later')).toHaveLength(1);
  });

  it('brings back nothing that was deleted here', async () => {
    await world.importAll();
    const { contents, statuspage } = world;
    const { id: pageId } = statuspage.account.page;
    const [group] = statuspage.account.groups;
    const [template] = statuspage.account.templates;
    await contents.componentGroups.delete(ask('group'), group?.id ?? '');
    await contents.components.archive(ask('component'), 'component001');
    await contents.templates.delete(ask('template'), template?.id ?? '');
    await contents.incidents.delete(ask('incident'), 'incident0005');
    world.access.clock.advance(dayMs);
    changeAtStatuspage(statuspage.account);

    await world.importAll();

    expect(await contents.componentGroups.list(pageId)).toEqual([]);
    const components = await contents.components.list(pageId);
    expect(components.map(({ id }) => id)).not.toContain('component001');
    const templates = await contents.templates.list(pageId);
    expect(templates.map(({ id }) => id)).not.toContain(template?.id);
    expect(await contents.incidents.read(pageId, 'incident0005')).toBeNull();
    const before = await readTables();
    await world.importAll();
    expect(await readTables()).toEqual(before);
  });

  it('leaves a downtime alone that began here at its time', async () => {
    const work = {
      ...{ id: 'maintenance1', name: 'Upgrade', status: 'scheduled' },
      ...{ scheduled_for: '2026-12-31T10:00:00Z', scheduled_until: '2026-12-31T11:00:00Z' },
      ...{ scheduled_auto_in_progress: true, scheduled_auto_completed: true },
      said: [['scheduled', '2026-12-30T10:00:00Z']] as const,
    };
    await openWith(readAccountWith({}, [work]));
    await world.importAll();
    world.access.clock.advance(hourMs + minuteMs);
    const { access, contents, statuspage } = world;
    const { timeSteps } = createStatusModule(access.parts).createClockServices(
      access.server.store,
      new SettableGate(),
    );
    const { id: pageId } = statuspage.account.page;
    await timeSteps.takeDueSteps(pageId);
    const running = await contents.downtimes.read(pageId, 'maintenance1');
    expect(running?.state).toBe(IncidentState.inProgress);
    findEvent(statuspage.account, 'maintenance1').name = 'Upgrade, renamed';

    const kept = listKept(await world.importAll());

    expect(await contents.downtimes.read(pageId, 'maintenance1')).toEqual(running);
    expect(kept.map(([name]) => name)).toEqual(['Upgrade, renamed']);
    access.clock.advance(hourMs);
    await timeSteps.takeDueSteps(pageId);
    const over = await contents.downtimes.read(pageId, 'maintenance1');
    expect(over?.state).toBe(IncidentState.completed);
    expect(over?.updates.filter(({ state }) => state === IncidentState.completed)).toHaveLength(1);
  });

  it('never sets a downtime back that began here, when the same import goes on after a stop', async () => {
    const work = {
      ...{ id: 'maintenance1', name: 'Upgrade', status: 'scheduled' },
      ...{ scheduled_for: '2026-12-31T10:00:00Z', scheduled_until: '2026-12-31T11:00:00Z' },
      ...{ scheduled_auto_in_progress: true, scheduled_auto_completed: true },
      said: [['scheduled', '2026-12-30T10:00:00Z']] as const,
    };
    await openWith(readAccountWith({}, [work]));
    const importId = await world.bringOver();
    await world.bringEventsOver(importId);
    const { access, contents, statuspage } = world;
    access.clock.advance(hourMs + minuteMs);
    const { timeSteps } = createStatusModule(access.parts).createClockServices(
      access.server.store,
      new SettableGate(),
    );
    const { id: pageId } = statuspage.account.page;
    await timeSteps.takeDueSteps(pageId);
    const running = await contents.downtimes.read(pageId, 'maintenance1');
    expect(running?.state).toBe(IncidentState.inProgress);

    await world.bringEventsOver(importId);

    // Asked before the clock goes on: set back, its step would be due for ever.
    expect(await contents.downtimes.read(pageId, 'maintenance1')).toEqual(running);
    await timeSteps.takeDueSteps(pageId);
    expect(await contents.downtimes.read(pageId, 'maintenance1')).toEqual(running);
  });

  it('never opens an incident again that was resolved here, when the same import goes on after a stop', async () => {
    const importId = await world.bringOver();
    await world.bringEventsOver(importId);
    const { contents, statuspage } = world;
    const { id: pageId } = statuspage.account.page;
    await contents.incidents.update(ask('over'), 'incident0005', {
      ...{ state: IncidentState.resolved, message: 'Resolved here.' },
    });
    const resolved = await contents.incidents.read(pageId, 'incident0005');

    const kept = listKept(await world.bringEventsOver(importId));

    expect(resolved?.state).toBe(IncidentState.resolved);
    expect(resolved?.updates.map(({ body }) => body)).toContain('Resolved here.');
    expect(await contents.incidents.read(pageId, 'incident0005')).toEqual(resolved);
    expect(kept.map(([name]) => name)).toEqual([resolved?.name]);
  });

  it('keeps the uptime of a day on which something failed here', async () => {
    const account = readRecordedAccount();
    account.incidents = [];
    await openWith(account);
    await world.importAll();
    const { clock } = world.access;
    // On the day of the first import one is down here for an hour. Statuspage hears nothing of it.
    for (const [id, ownStatus] of [
      ['down', ComponentStatus.majorOutage],
      ['up', ComponentStatus.operational],
    ] as const) {
      clock.advance(hourMs);
      await world.contents.components.change(ask(id), 'component001', { ownStatus });
    }
    clock.advance(dayMs);

    const kept = listKept(await world.importAll());

    const days = await getReader().readAll<object>({
      sql: "SELECT componentId FROM componentDay WHERE day = '2026-12-31' ORDER BY componentId",
      values: [],
    });
    expect(days.length).toBeGreaterThan(0);
    expect(days).not.toContainEqual({ componentId: 'component001' });
    const { name } = findComponent(account, 'component001');
    expect(kept.map(([one]) => one)).toEqual([name]);
    expect(kept[0]?.[1]).toContain('2026-12-31');
  });

  it('keeps what was set up here before the first import, and adds what is missing', async () => {
    const { contents, statuspage } = world;
    await contents.pageSettings.create(ask('setup'), {
      ...{ name: 'Set up here', timeZone: 'Europe/London', componentNames: ['Ours'] },
      suppressionKey: 'key',
    });
    statuspage.account.page.headline = 'Said there';

    const kept = listKept(await world.importAll());

    const { id: pageId } = statuspage.account.page;
    expect(await contents.pageSettings.read(pageId)).toMatchObject({
      ...{ name: 'Set up here', timeZone: 'Europe/London', headline: 'Said there' },
    });
    expect(kept.map(([name]) => name)).toEqual(['Name', 'Time zone']);
    const names = (await contents.components.list(pageId)).map(({ name }) => name);
    expect(names).toContain('Ours');
    expect(names.length).toBeGreaterThan(1);
  });

  it('brings back nobody who left', async () => {
    const account = readRecordedAccount();
    account.active = createPeople(3);
    account.quarantined = [];
    account.unsubscribed = [];
    await openWith(account);
    await world.importAll();
    const [left, deleted, chose] = account.active.map(({ id }) => id);
    const { outsideWrites } = world.access.server.store;
    await outsideWrites.write([
      {
        sql: `INSERT INTO suppression (addressHash, at, reason) SELECT addressHash, 1, 'left' FROM subscriber WHERE id = ?1`,
        values: [left ?? ''],
      },
      { sql: 'DELETE FROM subscriber WHERE id = ?1', values: [left ?? ''] },
      { sql: 'DELETE FROM subscriber WHERE id = ?1', values: [deleted ?? ''] },
    ]);
    // Also when they choose something else at Statuspage meanwhile.
    account.active = account.active.map((one) => ({ ...one, components: ['component001'] }));

    await world.importAll();

    const { subscriber, subscriberComponent } = await readTables();
    expect(subscriber).toHaveLength(1);
    expect(subscriber?.[0]).toContain(chose);
    expect(subscriberComponent).toHaveLength(1);
    const before = await readTables();
    await world.importAll();
    expect(await readTables()).toEqual(before);
  });

  it('goes on after a stop in every batch', async () => {
    // What differs from run to run by itself: random ids, and when it was written.
    const random = ['at', 'mark', 'suppressionKey', 'revision', 'linkToken', 'addressHash'];
    const compared = tables.filter((table) => !['change', 'componentStatusSpan'].includes(table));
    changeAtStatuspage(world.statuspage.account);
    const { contentWrites } = world.access.server.store;
    const counting = vi.spyOn(contentWrites, 'write');
    await world.importAll();
    const batchCount = counting.mock.calls.length;
    const whole = await readTables(compared, random);
    expect(batchCount).toBeGreaterThan(7);

    for (const isWritten of [false, true]) {
      for (let place = 0; place < batchCount; place += 1) {
        const account = readRecordedAccount();
        changeAtStatuspage(account);
        await openWith(account);
        await stopImport(place, isWritten);

        const problems = await world.importAll();

        const where = `${String(place)} ${String(isWritten)}`;
        expect(listKept(problems), where).toEqual([]);
        expect(await readTables(compared, random), where).toEqual(whole);
      }
    }
    // Read afresh after the stop, it finds other things at Statuspage, and still knows what it wrote itself.
    const contents = compared.filter((table) => table !== 'componentClaim');
    for (let place = 1; place < batchCount; place += 1) {
      await openWith(readRecordedAccount());
      await stopImport(place, true);
      const { account } = world.statuspage;
      await world.staging.discard(
        await world.staging.open(account.page.id, ImportSource.statuspage),
      );
      changeAtStatuspage(account);

      const problems = await world.importAll();

      expect(listKept(problems), String(place)).toEqual([]);
      const { componentClaim: _claims, ...rows } = whole;
      expect(await readTables(contents, random), String(place)).toEqual(rows);
    }
  });
});

describe('importing again what was changed here (F50, task 1807)', () => {
  it('keeps a description typed here, also once Statuspage has one', async () => {
    const { account } = world.statuspage;
    const [group] = account.groups;
    if (group === undefined) throw new Error('The account has no group.');
    const model = findComponent(account, 'component001');
    Object.assign(model, { description: null });
    Object.assign(group, { description: null });
    await world.importAll();
    const { components, componentGroups } = world.contents;
    const description = 'Typed here';
    await components.change(ask('component'), model.id, { description });
    await componentGroups.change(ask('group'), group.id, { description });
    const names = [group.name, model.name];

    // Statuspage has none, which clears nothing and is no other text either.
    expect(listKept(await world.importAll()).map(([name]) => name)).toEqual(names);
    Object.assign(model, { description: 'Written there' });
    Object.assign(group, { description: 'Written there' });
    expect(listKept(await world.importAll()).map(([name]) => name)).toEqual(names);

    const present = (await components.list(account.page.id)).find(({ id }) => id === model.id);
    expect(present?.description).toBe(description);
    expect((await componentGroups.list(account.page.id))[0]?.description).toBe(description);
  });

  it('refreshes a component whose description Statuspage has emptied, and keeps the text', async () => {
    const { account } = world.statuspage;
    const model = findComponent(account, 'component001');
    Object.assign(model, { description: 'From there' });
    await world.importAll();
    Object.assign(model, { description: null, name: 'Renamed there' });

    expect(listKept(await world.importAll())).toEqual([]);
    Object.assign(model, { name: 'Renamed again' });
    expect(listKept(await world.importAll())).toEqual([]);

    const present = await world.contents.components.list(account.page.id);
    expect(present.find(({ id }) => id === model.id)).toMatchObject({
      ...{ name: 'Renamed again', description: 'From there' },
    });
  });

  it('follows Statuspage again once both sides have agreed', async () => {
    await world.importAll();
    const { components } = world.contents;
    const model = findComponent(world.statuspage.account, 'component001');
    await components.change(ask('same'), model.id, { name: 'The same on both' });
    Object.assign(model, { name: 'The same on both' });
    const { length: logged } = (await readTables(['change'])).change ?? [];

    // Only a note is due, which is no change of the page.
    expect(listKept(await world.importAll())).toEqual([]);
    expect((await readTables(['change'])).change).toHaveLength(logged);
    Object.assign(model, { name: 'Later there' });
    expect(listKept(await world.importAll())).toEqual([]);

    const present = await components.list(world.statuspage.account.page.id);
    expect(present.find(({ id }) => id === model.id)?.name).toBe('Later there');
  });

  it('keeps an edit that comes between the look and the write, and logs only what it writes', async () => {
    await world.importAll();
    const { account } = world.statuspage;
    const { components } = world.contents;
    for (const id of ['component001', 'component003']) {
      Object.assign(findComponent(account, id), { name: `${id} there` });
    }
    interfereOnce('importComponents', () =>
      components.change(ask('meanwhile'), 'component001', { name: 'Meanwhile' }),
    );

    const kept = listKept(await world.importAll());

    expect(kept.map(([name]) => name)).toEqual(['component001 there']);
    const present = await components.list(account.page.id);
    expect(present.find(({ id }) => id === 'component001')?.name).toBe('Meanwhile');
    expect(present.find(({ id }) => id === 'component003')?.name).toBe('component003 there');
    const lines = (await readTables(['change'])).change?.filter((line) => line.includes(' there'));
    expect(lines).toHaveLength(1);
    expect(lines?.[0]).not.toContain('component001 there');
  });

  it('writes nothing when an edit leaves nothing to write', async () => {
    await world.importAll();
    const { account } = world.statuspage;
    const { components } = world.contents;
    Object.assign(findComponent(account, 'component001'), { name: 'Renamed there' });
    interfereOnce('importComponents', () =>
      components.change(ask('meanwhile'), 'component001', { name: 'Meanwhile' }),
    );
    const { length: logged = 0 } = (await readTables(['change'])).change ?? [];

    expect(listKept(await world.importAll())).toHaveLength(1);

    // The line of the edit, and no other.
    expect((await readTables(['change'])).change).toHaveLength(logged + 1);
  });

  it('gives a new page the name of Statuspage also after a stop right after it was made', async () => {
    const { contentWrites } = world.access.server.store;
    const write = contentWrites.write.bind(contentWrites);
    const stopping = vi.spyOn(contentWrites, 'write').mockImplementation(async (one) => {
      await write(one);
      throw new Error('stopped');
    });
    await expect(world.importAll()).rejects.toThrow('stopped');
    stopping.mockRestore();
    const { page } = world.statuspage.account;
    await world.staging.discard(await world.staging.open(page.id, ImportSource.statuspage));
    Object.assign(page, { name: 'Renamed there', time_zone: 'London' });

    expect(listKept(await world.importAll())).toEqual([]);

    expect(await world.contents.pageSettings.read(page.id)).toMatchObject({
      ...{ name: 'Renamed there', timeZone: 'Europe/London' },
    });
  });

  it('keeps an outage recorded here in the record of the component when that is worked out again', async () => {
    await world.importAll();
    const { clock } = world.access;
    const { components } = world.contents;
    const { account } = world.statuspage;
    // Of this one an open incident speaks, so each change of that has its record worked out.
    const id = 'component007';
    const downAtMs = clock.now().getTime();
    await components.change(ask('down'), id, { ownStatus: ComponentStatus.majorOutage });
    clock.advance(hourMs);
    await components.change(ask('up'), id, { ownStatus: ComponentStatus.operational });
    clock.advance(hourMs);
    changeAtStatuspage(account);

    await world.importAll();

    const lines = (await readTables(['change'])).change ?? [];
    expect(lines.filter((line) => line.includes('importSpans')).length).toBeGreaterThan(1);
    const spans = await getReader().readAll<object>({
      sql: `SELECT startedAt, endedAt FROM componentStatusSpan WHERE componentId = ?1 AND status = 'major_outage'`,
      values: [id],
    });
    expect(spans).toEqual([{ startedAt: downAtMs, endedAt: downAtMs + hourMs }]);
  });

  describe('an outage recorded here', () => {
    beforeEach(async () => {
      const account = readRecordedAccount();
      account.incidents = [];
      await openWith(account);
      await world.importAll();
      world.access.clock.advance(hourMs);
    });

    /** Sets the status of a component by hand. */
    async function setStatus(ownStatus: ComponentStatus): Promise<void> {
      await world.contents.components.change(ask(`set ${ownStatus}`), 'component001', {
        ownStatus,
      });
    }

    /** @returns the days that an import has stored of the component since the first one. */
    async function listStoredDays(): Promise<string[]> {
      const rows = await getReader().readAll<{ day: string }>({
        sql: "SELECT day FROM componentDay WHERE componentId = 'component001' AND day >= '2026-12-31' ORDER BY day",
        values: [],
      });
      return rows.map(({ day }) => day);
    }

    /** Puts the component down here for an hour on the day of the first import. */
    async function goDownForAnHour(): Promise<void> {
      await setStatus(ComponentStatus.majorOutage);
      world.access.clock.advance(hourMs);
      await setStatus(ComponentStatus.operational);
    }

    it('counts though the same run writes another status', async () => {
      await goDownForAnHour();
      world.access.clock.advance(dayMs);
      Object.assign(findComponent(world.statuspage.account, 'component001'), {
        ...{ status: 'degraded_performance', updated_at: '2027-01-01T08:00:00Z' },
      });

      expect(listKept(await world.importAll())).toHaveLength(1);

      expect(await listStoredDays()).toEqual([]);
      const { components } = world.contents;
      const present = await components.list(world.statuspage.account.page.id);
      expect(present.find(({ id }) => id === 'component001')?.ownStatus).toBe(
        ComponentStatus.degradedPerformance,
      );
    });

    it('counts on every later run', async () => {
      await goDownForAnHour();
      world.access.clock.advance(dayMs);
      await world.importAll();
      Object.assign(findComponent(world.statuspage.account, 'component001'), {
        ...{ status: 'degraded_performance', updated_at: '2027-01-01T08:00:00Z' },
      });
      await world.importAll();
      world.access.clock.advance(dayMs);

      expect(listKept(await world.importAll())).toHaveLength(1);

      expect(await listStoredDays()).toEqual(['2027-01-01']);
    });

    it('counts though both sides show the same status by now', async () => {
      await setStatus(ComponentStatus.majorOutage);
      Object.assign(findComponent(world.statuspage.account, 'component001'), {
        ...{ status: 'major_outage', updated_at: '2026-12-31T23:59:00Z' },
      });
      await world.importAll();
      world.access.clock.advance(dayMs);

      expect(listKept(await world.importAll())).toHaveLength(1);

      expect(await listStoredDays()).toEqual([]);
    });

    it('counts on each of its days, and only there', async () => {
      await setStatus(ComponentStatus.majorOutage);
      world.access.clock.advance(2 * dayMs);
      await setStatus(ComponentStatus.operational);
      world.access.clock.advance(2 * dayMs);

      const kept = listKept(await world.importAll());

      expect(kept).toHaveLength(1);
      expect(kept[0]?.[1]).toContain('2026-12-31, 2027-01-01, 2027-01-02');
      expect(await listStoredDays()).toEqual(['2027-01-03']);
    });

    it('counts when an incident of this page says it', async () => {
      const { incidents } = world.contents;
      const down = [{ id: 'component001', status: ComponentStatus.majorOutage }];
      await incidents.open(ask('open'), {
        ...{ id: 'ownincident1', name: 'Ours', state: IncidentState.investigating },
        ...{ message: 'Down.', components: down },
      });
      world.access.clock.advance(hourMs);
      const up = [{ id: 'component001', status: ComponentStatus.operational }];
      await incidents.update(ask('end'), 'ownincident1', {
        ...{ state: IncidentState.resolved, message: 'Up.', components: up },
      });
      world.access.clock.advance(dayMs);

      expect(listKept(await world.importAll())).toHaveLength(1);

      expect(await listStoredDays()).toEqual([]);
    });
  });

  it('counts an imported incident that was made worse here by what was said here', async () => {
    const event = {
      ...{ id: 'incident0001', name: 'Slow', status: 'investigating' },
      said: [
        [
          'investigating',
          '2026-12-31T07:00:00Z',
          ['component001', 'operational', 'degraded_performance'],
        ],
      ] as const,
    };
    await openWith(readAccountWith({ component001: 'degraded_performance' }, [event]));
    await world.importAll();
    const { clock } = world.access;
    const { incidents } = world.contents;
    clock.advance(hourMs);
    const say = async (state: IncidentState, status: ComponentStatus): Promise<void> => {
      await incidents.update(ask(`say ${status}`), 'incident0001', {
        ...{ state, message: 'Said here.', components: [{ id: 'component001', status }] },
      });
    };
    await say(IncidentState.identified, ComponentStatus.majorOutage);
    clock.advance(hourMs);
    await say(IncidentState.resolved, ComponentStatus.operational);
    clock.advance(dayMs);

    const kept = listKept(await world.importAll());

    expect(kept.some(([, text]) => text?.includes('2026-12-31') === true)).toBe(true);
    const { uptime } = await world.findPublicComponent('component001');
    expect(uptime?.uptimePercent).toBeLessThan(100);
  });
});
