import {
  ChangeActorKind,
  ComponentStatus,
  EventKind,
  type IContentRequest,
  type ISiteEvent,
  IncidentImpact,
  IncidentOrigin,
  IncidentState,
} from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import { ImportSubject } from '../enums/import-subject.enum.js';
import { ImportWorld } from '../test-support/import-world.spec-support.js';
import {
  findEvent,
  type IEventParts,
  readAccountWith,
} from '../test-support/statuspage-events.spec-support.js';
import type { IStandInAccount } from '../test-support/statuspage-stand-in.spec-support.js';

let world: ImportWorld;

beforeEach(async () => {
  world = await ImportWorld.open();
});

afterEach(() => world.close());

/** Brings an account over, with everything that belongs to it. */
async function bring(account?: IStandInAccount): Promise<string> {
  if (account !== undefined) {
    await world.close();
    world = await ImportWorld.open(account);
  }
  const importId = await world.bringOver();
  await world.bringEventsOver(importId);
  return importId;
}

/** @returns a request of a member. */
function ask(id: string): IContentRequest {
  const actor = { kind: ChangeActorKind.member, id: 'anna' };
  return { seenRevision: null, change: { id, pageId: world.statuspage.account.page.id, actor } };
}

/** @returns an incident or a downtime as readers get it. */
async function findPublic(id: string): Promise<ISiteEvent> {
  const event = (await world.readPublicModel()).events.find((one) => one.id === id);
  if (event === undefined) throw new Error(`Readers do not get ${id}.`);
  return event;
}

/** @returns what readers see of each component. */
async function readStatuses(): Promise<Record<string, string>> {
  const { components } = await world.readPublicModel();
  return Object.fromEntries(components.map(({ id, shownStatus }) => [id, shownStatus]));
}

/** @returns every row that the import wrote, but for the ids of the spans and for what changes with each write. */
async function readTables(): Promise<object[][]> {
  const tables = [
    'incident',
    'incidentUpdate',
    'incidentComponent',
    'componentClaim',
    'component',
    'template',
  ];
  const { reader } = world.access.server.store;
  const lists = tables.map((table) =>
    reader.readAll<object>({ sql: `SELECT * FROM ${table} ORDER BY 1, 2, 3`, values: [] }),
  );
  const spans = reader.readAll<object>({
    sql: 'SELECT componentId, status, startedAt, endedAt FROM componentStatusSpan ORDER BY 1, 3',
    values: [],
  });
  return Promise.all([...lists, spans]);
}

const today = '2026-12-31';

describe('ImportIncidentService (F50, task 1805)', () => {
  it('keeps the address of every incident', async () => {
    await bring();

    const files = await world.publish();
    const { events } = await world.readPublicModel();
    const { incidents } = world.statuspage.account;
    expect(events.map(({ id }) => id).toSorted()).toEqual(incidents.map(({ id }) => id).toSorted());
    for (const { id, incident_updates, name, scheduled_for } of incidents) {
      const event = events.find((one) => one.id === id);
      expect(event, id).toMatchObject({
        name,
        kind: scheduled_for === null ? EventKind.incident : EventKind.maintenance,
      });
      expect(files.get(`incidents/${id}`), id).toBeDefined();
      // That of a postmortem comes with the postmortem.
      const updates = incident_updates.filter(({ status }) => status !== 'postmortem');
      expect(event?.updates.map((update) => update.id).toSorted(), id).toEqual(
        updates.map((update) => update.id).toSorted(),
      );
    }
  });

  it('keeps the states, the times and the impact', async () => {
    await bring();

    const open = await findPublic('incident0005');
    expect(open).toMatchObject({
      ...{ state: 'monitoring', impact: 'major', resolvedAtMs: null },
      startedAtMs: Date.parse('2026-12-30T16:19:51.333Z'),
      publishedAtMs: Date.parse('2026-12-30T16:19:51.333Z'),
      updatedAtMs: Date.parse('2026-12-30T16:19:55.380Z'),
      monitoringAtMs: Date.parse('2026-12-30T16:19:55.355Z'),
    });
    expect(open.updates.map(({ displayAtMs, state }) => [state, displayAtMs])).toEqual([
      ['monitoring', Date.parse('2026-12-30T16:19:55.355Z')],
      ['identified', Date.parse('2026-12-30T16:19:52.865Z')],
      ['investigating', Date.parse('2026-12-30T16:19:51.551Z')],
    ]);
    // Typed in in December: its day is not that of the typing.
    expect(await findPublic('incident0115')).toMatchObject({
      ...{ state: 'resolved', impact: 'major' },
      startedAtMs: Date.parse('2024-02-22T00:00:00Z'),
      publishedAtMs: Date.parse('2024-02-22T00:00:00Z'),
      resolvedAtMs: Date.parse('2024-02-22T00:00:00Z'),
    });
    expect((await findPublic('incident0002')).resolvedAtMs).toBe(
      Date.parse('2026-12-30T16:24:29.761Z'),
    );
    const pageId = world.statuspage.account.page.id;
    expect(await world.contents.incidents.read(pageId, 'incident0006')).toMatchObject({
      ...{ origin: IncidentOrigin.import, isAutomatic: false, impact: IncidentImpact.maintenance },
      metadataJson: '{"tickets":{"team":"payments","number":42}}',
    });
  });

  it('keeps closed what is closed, also when somebody corrects it here', async () => {
    // The example of every new page: the time of its first update lies after that of its end.
    await bring();
    const { incidents } = world.contents;
    const { id: pageId } = world.statuspage.account.page;

    const example = await findPublic('incident0010');
    expect(example.state).toBe('resolved');
    const end = Date.parse('2026-12-29T16:24:32.220Z');
    expect(example.updates.map(({ displayAtMs, id }) => [id, displayAtMs])).toEqual([
      ['update000015', end],
      ['update000018', end],
      ['update000017', Date.parse('2026-12-29T16:20:32.021Z')],
      ['update000016', Date.parse('2026-12-29T16:14:32.155Z')],
    ]);

    for (const [id, updateId] of [
      ['incident0010', 'update000018'],
      ['incident0002', 'update000003'],
      ['incident0012', 'update000021'],
    ] as const) {
      const before = await findPublic(id);
      await incidents.editUpdate(ask(id), id, updateId, { message: 'Said better.' });
      const { state, impact, resolvedAtMs, startedAtMs } = before;
      expect(await findPublic(id)).toMatchObject({ state, impact, resolvedAtMs, startedAtMs });
      expect(await incidents.read(pageId, id)).toMatchObject({ state: IncidentState.resolved });
    }
  });

  it('shows the components as Statuspage does, and gives each back when its incident ends', async () => {
    await bring();
    const { components } = world.statuspage.account;
    expect(await readStatuses()).toEqual(
      Object.fromEntries(
        components.filter(({ group }) => !group).map(({ id, status }) => [id, status]),
      ),
    );

    const resolve = { state: IncidentState.resolved, message: 'Done.' };
    await world.contents.incidents.update(ask('end'), 'incident0005', resolve);
    expect(await readStatuses()).toMatchObject({ component007: 'operational' });
  });

  it('is never green while Statuspage is not, whoever set the status', async () => {
    const opened = `${today}T06:00:00Z`;
    const later = `${today}T07:00:00Z`;
    const outage: IEventParts = {
      ...{ id: 'outage000000', status: 'identified' },
      said: [
        ['investigating', opened, ['component001', 'operational', 'partial_outage']],
        ['identified', later],
      ],
    };
    const mentioning: IEventParts = {
      ...{ id: 'mentioning00', status: 'investigating' },
      said: [['investigating', opened, ['component001', 'operational', 'operational']]],
    };
    const work: IEventParts = {
      ...{ id: 'work00000000', status: 'in_progress', scheduled_for: opened },
      scheduled_until: '2027-01-02T00:00:00Z',
      said: [['in_progress', opened, ['component001', 'operational', 'under_maintenance']]],
    };
    const cases: ReadonlyArray<
      readonly [status: string, events: readonly IEventParts[], afterwards: string]
    > = [
      ['partial_outage', [outage], 'operational'],
      // Somebody has set another status by hand since.
      ['major_outage', [outage], 'operational'],
      ['degraded_performance', [outage], 'operational'],
      ['operational', [outage], 'operational'],
      // One only speaks of the component: it does not keep it down once the other is over.
      ['partial_outage', [mentioning, outage], 'operational'],
      ['major_outage', [mentioning], 'major_outage'],
      ['under_maintenance', [outage, work], 'under_maintenance'],
      ['under_maintenance', [outage], 'under_maintenance'],
      // The work goes on after the outage.
      ['major_outage', [outage, work], 'under_maintenance'],
      // Worse than the work on it: set by hand.
      ['major_outage', [work], 'major_outage'],
      ['major_outage', [], 'major_outage'],
    ];
    for (const [status, events, afterwards] of cases) {
      const label = `${status} with ${events.map(({ id }) => id).join(' and ')}`;
      await bring(readAccountWith({ component001: status }, events));
      expect((await readStatuses()).component001, label).toBe(status);

      if (events.includes(outage)) {
        const end = { state: IncidentState.resolved, message: 'Done.' };
        await world.contents.incidents.update(ask('end'), 'outage000000', end);
      }
      expect((await readStatuses()).component001, `${label}, after it`).toBe(afterwards);
    }
  });

  it('counts the outages of today, and those that were typed in afterwards never', async () => {
    const changes = (before: string, after: string): readonly [string, string, string] => [
      'component001',
      before,
      after,
    ];
    await bring(
      readAccountWith({}, [
        {
          ...{ id: 'morning00000', status: 'resolved', resolved_at: `${today}T06:10:00Z` },
          said: [
            ['investigating', `${today}T06:00:00Z`, changes('operational', 'major_outage')],
            ['resolved', `${today}T06:10:00Z`, changes('major_outage', 'operational')],
          ],
        },
        {
          ...{ id: 'typed0000000', status: 'resolved', resolved_at: `${today}T03:00:00Z` },
          created_at: `${today}T01:00:00Z`,
          said: [['resolved', `${today}T03:00:00Z`, changes('major_outage', 'major_outage')]],
        },
      ]),
    );

    const { uptime } = await world.findPublicComponent('component001');
    const sixOClock = Date.parse(`${today}T06:00:00Z`);
    expect(uptime?.spans.filter(({ status }) => status !== ComponentStatus.operational)).toEqual([
      {
        ...{ status: ComponentStatus.majorOutage, startedAtMs: sixOClock },
        endedAtMs: sixOClock + 600_000,
      },
    ]);
    // Ten minutes of two days: it counts since yesterday.
    expect(uptime?.uptimePercent).toBe(99.65);
  });

  it('brings the published postmortem over with its time, and no draft', async () => {
    await bring();

    expect((await findPublic('incident0012')).postmortem).toEqual({
      text: '## What happened\n\nA disk was full. *Ours.*\n\n* one\n* two',
      publishedAtMs: Date.parse('2026-12-30T16:20:07.307Z'),
    });
    expect((await findPublic('incident0011')).postmortem).toBeNull();
    const [row] = await world.access.server.store.reader.readAll<object>({
      sql: "SELECT COUNT(*) AS count FROM incident WHERE postmortemText LIKE '%draft%'",
      values: [],
    });
    expect(row).toEqual({ count: 0 });
  });

  it('keeps paragraphs and links, and writes a script as text', async () => {
    await bring();

    expect((await findPublic('incident0006')).updates[0]?.text).toBe(
      'One bank answers **slowly**.\n\nSee [the details](<https://example.com/details>).',
    );
    expect((await findPublic('incident0008')).updates[0]?.text).toBe(
      'We are moving to a bigger database.\n\nReads go on.',
    );
    expect((await findPublic('incident0005')).name).toBe(
      'Late receipts & "odd" names <script>alert(1)</script>',
    );
  });

  it('brings over as many of each as the preview says', async () => {
    const importId = await bring();

    const report = await world.previews.createReport(importId);
    const counts = [
      ...[ImportSubject.incidents, ImportSubject.maintenances, ImportSubject.postmortems],
      ...[ImportSubject.incidentMetadata, ImportSubject.templates],
    ].map((subject) => report?.lines.find((line) => line.subject === subject)?.count);
    const [row] = await world.access.server.store.reader.readAll<Record<string, number>>({
      sql: `SELECT COUNT(*) FILTER (WHERE kind = 'incident') AS incidents,
    COUNT(*) FILTER (WHERE kind = 'maintenance') AS maintenances, COUNT(postmortemText) AS postmortems,
    COUNT(metadataJson) AS metadata, (SELECT COUNT(*) FROM template) AS templates FROM incident`,
      values: [],
    });
    expect(Object.values(row ?? {})).toEqual(counts);
  });

  it('makes nothing twice', async () => {
    const importId = await bring();
    const once = await readTables();

    await world.bringEventsOver(importId);

    expect(await readTables()).toEqual(once);
  });

  it('makes good what a stop left undone when it runs again', async () => {
    const importId = await bring();
    const once = await readTables();
    await world.close();
    world = await ImportWorld.open();
    expect(await world.bringOver()).toBe(importId);
    const { eventImports } = world.contents;
    const rebuild = eventImports.rebuildSpans.bind(eventImports);
    eventImports.rebuildSpans = (): Promise<never> => Promise.reject(new Error('Stopped.'));
    await expect(world.bringEventsOver(importId)).rejects.toThrow('Stopped.');
    eventImports.rebuildSpans = rebuild;

    await world.bringEventsOver(importId);

    expect(await readTables()).toEqual(once);
  });

  it('takes an outage off a component that its incident does not name any more', async () => {
    const outageOf = (id: string): IStandInAccount =>
      readAccountWith({}, [
        {
          ...{ id: 'outage000000', status: 'resolved', resolved_at: `${today}T07:00:00Z` },
          said: [
            ['investigating', `${today}T06:00:00Z`, [id, 'operational', 'major_outage']],
            ['resolved', `${today}T07:00:00Z`, [id, 'major_outage', 'operational']],
          ],
        },
      ]);
    const importId = await bring(outageOf('component001'));
    const [incident] = outageOf('component003').incidents;
    if (incident === undefined) throw new Error('There is no incident.');
    const kind = ImportItemKind.incident;
    await world.staging.save(importId, [
      { kind, externalId: 'outage000000', state: ImportItemState.read, document: incident },
    ]);

    await world.bringEventsOver(importId);

    const readOutages = async (id: string): Promise<number | undefined> =>
      (await world.findPublicComponent(id)).uptime?.spans.filter(
        ({ status }) => status === ComponentStatus.majorOutage,
      ).length;
    expect(await readOutages('component001')).toBe(0);
    expect(await readOutages('component003')).toBe(1);
  });

  it('leaves an incident behind of which nothing was ever said, and the preview names it', async () => {
    const account = readAccountWith({ component001: 'major_outage' }, [
      {
        ...{ id: 'outage000000', status: 'investigating' },
        said: [['investigating', `${today}T06:00:00Z`]],
      },
      { id: 'silent000000', name: 'Never said', status: 'investigating', said: [] },
      { id: 'written00000', name: 'Only a postmortem', status: 'postmortem', said: [] },
    ]);
    const [component] = account.components.filter(({ id }) => id === 'component001');
    const written = findEvent(account, 'written00000').incident_updates;
    const [model] = findEvent(account, 'outage000000').incident_updates;
    if (component === undefined || model === undefined) throw new Error('Something is missing.');
    findEvent(account, 'silent000000').components.push(component);
    written.push({ ...model, id: 'text00000000', status: 'postmortem' });

    const importId = await bring(account);

    const { events } = await world.readPublicModel();
    expect(events.map(({ id }) => id)).toEqual(['outage000000']);
    // No incident holds it, so it is down by itself.
    expect(await readStatuses()).toMatchObject({ component001: 'major_outage' });
    const report = await world.previews.createReport(importId);
    const find = (subject: ImportSubject): object | undefined =>
      report?.lines.find((line) => line.subject === subject);
    expect(find(ImportSubject.incidents)).toMatchObject({ count: 1 });
    expect(find(ImportSubject.emptyEvents)).toMatchObject({
      ...{ count: 2, names: ['Never said', 'Only a postmortem'] },
    });
  });

  it('takes no metadata for none', async () => {
    const parts = { id: 'plain0000000', status: 'investigating', metadata: null };
    await bring(
      readAccountWith({}, [{ ...parts, said: [['investigating', `${today}T06:00:00Z`]] }]),
    );

    const pageId = world.statuspage.account.page.id;
    expect(await world.contents.incidents.read(pageId, 'plain0000000')).toMatchObject({
      metadataJson: null,
    });
  });

  it('leaves out a component that the page does not have', async () => {
    const at = `${today}T06:00:00Z`;
    const change = ['component001', 'operational', 'major_outage'] as const;
    const account = readAccountWith({ component001: 'major_outage' }, [
      { id: 'outage000000', status: 'investigating', said: [['investigating', at, change]] },
    ]);
    const outage = findEvent(account, 'outage000000');
    const [update] = outage.incident_updates;
    const [named] = outage.components;
    if (update === undefined || named === undefined) throw new Error('It names nothing.');
    outage.components.push({ ...named, id: 'deleted' });
    update.affected_components?.push({
      ...{
        code: 'deleted',
        name: 'Deleted',
        old_status: 'operational',
        new_status: 'major_outage',
      },
    });

    await bring(account);

    const { components } = await findPublic('outage000000');
    expect(components).toEqual([
      { componentId: 'component001', name: 'API (example)', status: ComponentStatus.majorOutage },
    ]);
  });

  it('brings years of history over in batches, and the server answers in between', async () => {
    const parts = Array.from({ length: 1_500 }, (_value, place): IEventParts => {
      const at = (minutes: number): string =>
        new Date(Date.UTC(2019, 0, 1 + place, 8, minutes)).toISOString();
      const id = `component00${String((place % 7) + 1)}`;
      return {
        ...{ id: `past${String(place).padStart(8, '0')}`, status: 'resolved', resolved_at: at(50) },
        said: [
          ['investigating', at(0), [id, 'operational', 'major_outage']],
          ...Array.from({ length: 8 }, (_one, step) => ['identified', at(5 * step + 5)] as const),
          ['resolved', at(50), [id, 'major_outage', 'operational']],
        ],
      };
    });
    const account = readAccountWith({}, parts);
    const longText = `<p>${'We are looking into it. '.repeat(100)}</p>`;
    for (const { incident_updates: updates } of account.incidents) {
      for (const update of updates) update.body = longText;
    }
    await world.close();
    world = await ImportWorld.open(account);
    const importId = await world.bringOver();
    let answerCount = 0;
    const server = setInterval(() => (answerCount += 1), 0);

    await world.bringEventsOver(importId);
    clearInterval(server);

    const [row] = await world.access.server.store.reader.readAll<object>({
      sql: `SELECT (SELECT COUNT(*) FROM incident) AS incidents, (SELECT COUNT(*) FROM incidentUpdate) AS updates,
    (SELECT COUNT(*) FROM componentStatusSpan WHERE status = 'major_outage') AS outages`,
      values: [],
    });
    expect(row).toEqual({ incidents: 1_500, updates: 15_000, outages: 1_500 });
    // Once between two batches at the least.
    expect(answerCount).toBeGreaterThanOrEqual(15);
    // What the components showed is worked out once, after the incidents and in two portions.
    const rebuilt = await world.access.server.store.reader.readAll<object>({
      sql: "SELECT id FROM change WHERE action = 'importSpans'",
      values: [],
    });
    expect(rebuilt).toHaveLength(2);
  }, 300_000);
});
