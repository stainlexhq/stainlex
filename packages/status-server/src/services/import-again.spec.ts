import {
  ChangeActorKind,
  ComponentStatus,
  createStatusModule,
  type IContentRequest,
  type IImportSorting,
  ImportedRowKind,
  IncidentState,
  type IStatusReader,
} from '@stainlex/status';
import { SettableGate } from '@stainlex/status/test-support/status-clock-fixture';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ImportWorld } from '../test-support/import-world.spec-support.js';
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
    // The people of task 1806 go by the same rule: what somebody has chosen, without their address.
    const { store } = world.access.server;
    const target = await world.contents.pageSettings.create(ask('setup'), {
      ...{ name: 'Larkmoor', timeZone: 'UTC', componentNames: [], suppressionKey: 'key' },
    });
    const { importMerges } = world.contents;
    const everything = JSON.stringify(['active', 1, []]);
    const arrive = async (incoming: string): Promise<IImportSorting> => {
      const ids = ['person000001', 'person000002', 'person000003'];
      const rows = await store.reader.readAll<{ id: string; state: string; isWholePage: number }>({
        sql: 'SELECT id, state, isWholePage FROM subscriber',
        values: [],
      });
      const present = new Map(
        rows.map(({ id, isWholePage, state }) => [id, JSON.stringify([state, isWholePage, []])]),
      );
      const context = { reader: store.reader, atMs: world.access.clock.now().getTime() };
      const sorting = await importMerges.sort(
        context,
        ImportedRowKind.subscriber,
        ids.map((id) => ({ id, incoming, present: present.get(id) ?? null })),
      );
      await store.outsideWrites.write([
        ...[...sorting.dueIds].map((id) => ({
          sql: `INSERT INTO subscriber (id, pageId, channel, address, addressHash, state, isWholePage, linkToken, createdAt, consentJson)
  VALUES (?1, ?2, 'email', ?1, ?1, 'active', 1, ?1, 0, '{}') ON CONFLICT (id) DO NOTHING`,
          values: [id, target.pageId],
        })),
        ...sorting.notes,
      ]);
      return sorting;
    };
    expect((await arrive(everything)).dueIds.size).toBe(3);
    await store.outsideWrites.write([
      { sql: "DELETE FROM subscriber WHERE id = 'person000001'", values: [] },
      { sql: "UPDATE subscriber SET isWholePage = 0 WHERE id = 'person000002'", values: [] },
    ]);

    const again = await arrive(everything);

    expect([...again.dueIds]).toEqual([]);
    expect(again.keptIds).toEqual(['person000002']);
    // Also when they chose something else at Statuspage since.
    const later = await arrive(JSON.stringify(['quarantined', 1, []]));
    expect([...later.dueIds]).toEqual(['person000003']);
  });

  it('goes on after a stop in every batch', async () => {
    // What differs from run to run by itself: random ids, and when it was written.
    const random = ['at', 'mark', 'suppressionKey', 'revision'];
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
      await world.staging.discard(await world.staging.open(account.page.id));
      changeAtStatuspage(account);

      const problems = await world.importAll();

      expect(listKept(problems), String(place)).toEqual([]);
      const { componentClaim: _claims, ...rows } = whole;
      expect(await readTables(contents, random), String(place)).toEqual(rows);
    }
  });
});
