import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportSubject } from '../enums/import-subject.enum.js';
import { SourceProblem } from '../enums/source-problem.enum.js';
import { ImportRefusedException } from '../exceptions/import-refused.exception.js';
import { SourceUnreadableException } from '../exceptions/source-unreadable.exception.js';
import type { IJsonObject, JsonValue } from '../interfaces/i-json-value.js';
import {
  type IInstatusAccount,
  type IInstatusRefusals,
  instatusOrigin,
  instatusStandInKey,
  readInstatusAccount,
  readInstatusFixture,
} from '../test-support/instatus-stand-in.spec-support.js';
import { InstatusWorld } from '../test-support/instatus-world.spec-support.js';
import type { IStandInAnswer } from '../test-support/statuspage-stand-in.spec-support.js';

const pageId = 'cm0larkmoorpage0000000000';

const harbour = 'cm0harbour000000000000000';

const moorings = 'cm0group00000000000000000';

/** Every address that a reading asks for (raw 20 and 21). */
const allowedAddresses = [
  '/v2/pages',
  `/v1/${pageId}/outages`,
  `/v2/${pageId}/components`,
  `/v1/${pageId}/incidents`,
  `/v1/${pageId}/maintenances`,
  `/v1/${pageId}/templates`,
  `/v1/${pageId}/generic-notices`,
  `/v1/${pageId}/metrics`,
  `/v2/${pageId}/subscribers`,
];

let world: InstatusWorld;

beforeEach(async () => {
  world = await InstatusWorld.open();
});

afterEach(() => world.close());

/** Starts again with an empty database and a changed account. */
async function openWith(change: (account: IInstatusAccount) => void): Promise<void> {
  const account = readInstatusAccount();
  change(account);
  await world.close();
  world = await InstatusWorld.open(account);
}

/** @returns the row with an id. */
function findRow(rows: readonly IJsonObject[], id: string): IJsonObject {
  const row = rows.find((one) => one.id === id);
  if (row === undefined) throw new Error(`There is no row ${id}.`);
  return row;
}

/** Changes the row with an id. */
function changeRow(rows: IJsonObject[], id: string, fields: IJsonObject): void {
  rows[rows.indexOf(findRow(rows, id))] = { ...findRow(rows, id), ...fields };
}

/** @returns the rows in a field. */
function listRows(row: IJsonObject | undefined, name: string): IJsonObject[] {
  return [...((row?.[name] ?? []) as readonly IJsonObject[])];
}

/** @returns copies of the first row, each with an id of its own. */
function repeat(rows: readonly IJsonObject[], count: number): IJsonObject[] {
  return Array.from({ length: count }, (_value, place) => ({
    ...rows[0],
    id: `cm0more${String(place).padStart(18, '0')}`,
  }));
}

/** @returns why a reading failed. */
async function readFailure(): Promise<SourceUnreadableException> {
  const failure = await world.read().catch((error: unknown) => error);
  if (failure instanceof SourceUnreadableException) return failure;
  throw new Error('The reading did not fail as it should.', { cause: failure });
}

/** Makes one list answer with something else. */
function answerList(name: string, answer: IStandInAnswer): void {
  world.instatus.answerFirst = (path): IStandInAnswer | null =>
    path.includes(`/${name}?`) ? answer : null;
}

describe('InstatusSourceReader: what it asks (F50, task 1908)', () => {
  it('asks documented addresses only', async () => {
    expect((await world.read()).isComplete).toBe(true);

    const urls = world.instatus.urls.map((url) => new URL(url));
    expect([...new Set(urls.map(({ origin }) => origin))]).toEqual([instatusOrigin]);
    expect(new Set(urls.map(({ pathname }) => pathname))).toEqual(new Set(allowedAddresses));
    // Whether the key may read the people is asked with one row; the recorded one may not.
    const lists = urls.filter(({ pathname }) => !pathname.endsWith('/subscribers'));
    expect(lists.every(({ searchParams }) => searchParams.get('per_page') === '100')).toBe(true);
    expect(urls.length - lists.length).toBe(1);
  });

  it('continues where it stopped', async () => {
    const enlarge = (account: IInstatusAccount): void => {
      account.incidents.push(...repeat(account.incidents, 150));
    };
    await openWith(enlarge);
    // What goes on is longer when the reading takes longer.
    const readStable = async (): Promise<object[]> =>
      (await world.readRows()).filter(({ kind }) => kind !== ImportItemKind.dayUnderWay);
    await world.read();
    const wholeRows = await readStable();
    const wholePaths = [...new Set(world.instatus.paths)].sort();

    await openWith(enlarge);
    let isComplete = false;
    let turnCount = 0;
    while (!isComplete) {
      // Each reader is a new one, as after a restart. The first two answers find the page, and
      // the third says again that the key may not read the people. It stops while the fifth is on the way.
      const stop = new AbortController();
      let count = 0;
      world.onRequest = (): void => {
        count += 1;
        if (count === 5) stop.abort();
      };
      ({ isComplete } = await world.read(stop.signal));
      turnCount += 1;
      expect(turnCount).toBeLessThan(30);
    }

    expect(turnCount).toBeGreaterThan(10);
    expect(await readStable()).toEqual(wholeRows);
    expect([...new Set(world.instatus.paths)].sort()).toEqual(wholePaths);
    // Of the lists, only the answer that was under way is asked for again.
    const lists = world.instatus.paths.filter((path) => !/^\/v2\/pages|\/subscribers\?/.test(path));
    expect(lists.length - new Set(lists).size).toBeLessThan(turnCount);
  });

  it('loses no maintenance when the incidents are too old to be used, and they are not', async () => {
    await openWith(() => undefined);
    await world.read();
    const wholeRows = await world.readRows();
    await openWith(() => undefined);
    const stop = new AbortController();
    world.onRequest = (path): void => {
      if (path.includes('/maintenances?per_page=100&page=1')) {
        world.access.clock.advance(30 * 60_000);
      }
      if (path.includes('/templates?')) stop.abort();
    };
    expect((await world.read(stop.signal)).isComplete).toBe(false);
    world.access.clock.advance(40 * 60_000);
    world.onRequest = (): void => undefined;

    expect((await world.read()).isComplete).toBe(true);

    const { incident } = ImportItemKind;
    const isEvent = ({ kind }: (typeof wholeRows)[number]): boolean => kind === incident;
    expect((await world.readRows()).filter(isEvent)).toEqual(wholeRows.filter(isEvent));
  });

  it('keeps to a hundred requests in five minutes', async () => {
    await openWith((account) => {
      account.incidents = repeat(account.incidents.slice(2), 12_000);
    });

    expect((await world.read()).isComplete).toBe(true);

    const { requestTimes } = world;
    expect(requestTimes.length).toBeGreaterThan(130);
    for (const from of requestTimes) {
      const within = requestTimes.filter((time) => time >= from && time < from + 300_000);
      expect(within.length).toBeLessThanOrEqual(100);
    }
    expect(world.instatus.busyCount).toBe(0);
  });

  it('waits for the reset when somebody else has used the limit up', async () => {
    world.instatus.requestsAtMost = 1;
    const waits: number[] = [];
    world.onPause = (durationMs): void => void waits.push(durationMs);

    expect((await world.read()).isComplete).toBe(true);

    // It sees that nothing remains. The client that reads the page after the list of pages is a new one, and learns it from the first
    // answer, which is about another address.
    expect(world.instatus.busyCount).toBe(0);
    // A lease lasts two minutes, and is renewed between two waits.
    expect(Math.max(...waits)).toBe(60_000);
  });

  it('refuses a private page before it reads more', async () => {
    await openWith((account) => changeRow(account.pages, pageId, { pageType: 'PRIVATE' }));

    await expect(world.read()).rejects.toBeInstanceOf(ImportRefusedException);

    expect(world.instatus.paths.every((path) => path.startsWith('/v2/pages?'))).toBe(true);
    expect(await world.readRows()).toEqual([]);
  });
});

describe('InstatusSourceReader: what it keeps (F50, task 1908)', () => {
  it('finds the components of a group in the group, in the order of the page', async () => {
    const { importId } = await world.read();

    const components = await world.listDocuments(importId, ImportItemKind.component);
    expect(
      components.map(({ group_id, name, position }) => [name, group_id, position]).sort(),
    ).toEqual([
      ['Card payments', null, 1],
      ['Fog Relay', null, 6],
      ['Harbour API', null, 2],
      ['Lantern Web', null, 3],
      ['North Mooring', moorings, 1],
      ['Quiet Buoy', null, 5],
      ['South Mooring', moorings, 2],
    ]);
    const groups = await world.listDocuments(importId, ImportItemKind.componentGroup);
    expect(groups).toMatchObject([
      { id: moorings, name: 'Moorings', description: 'An invented group', position: 4 },
    ]);
    const hidden = components.filter(({ showcase }) => !showcase);
    expect(hidden.map(({ name }) => name)).toEqual(['Quiet Buoy']);
    const found = components.find(({ id }) => id === harbour);
    expect(found).toMatchObject({ start_date: '2026-08-25', description: 'Invented for a test' });
  });

  it('takes a group as an id and as an object', async () => {
    const [byId, byObject] = ['cm0childbyid0000000000000', 'cm0childbyobject000000000'];
    await openWith((account) => {
      const child = readInstatusFixture<IJsonObject>('component-in-group');
      changeRow(account.components, moorings, { children: [] });
      account.components.push(
        { ...child, id: byId, group: moorings, groupId: null },
        { ...child, id: byObject, groupId: null },
      );
    });

    const { importId } = await world.read();

    const components = await world.listDocuments(importId, ImportItemKind.component);
    const groupIds = new Map(components.map(({ group_id, id }) => [id, group_id]));
    expect([byId, byObject, harbour].map((id) => groupIds.get(id))).toEqual([
      ...[moorings, moorings, null],
    ]);
    const groups = await world.listDocuments(importId, ImportItemKind.componentGroup);
    expect(groups.map(({ id }) => id)).toEqual([moorings]);
  });

  it('takes the state of a component from the update, not from today', async () => {
    const id = 'cm0night00000000000000000';
    await openWith((account) => {
      // It is over for a week, and its components are down today by something else.
      const components = listRows(findRow(account.incidents, id), 'components');
      changeRow(account.incidents, id, {
        components: components.map((one) => ({ ...one, status: 'MAJOROUTAGE' })),
      });
    });

    const { importId } = await world.read();

    const incidents = await world.listDocuments(importId, ImportItemKind.incident);
    const night = incidents.find((incident) => incident.id === id);
    const code = harbour;
    expect(
      night?.incident_updates.map(({ affected_components, status }) => [
        status,
        affected_components?.find((one) => one.code === code),
      ]),
    ).toEqual([
      ['resolved', { code, old_status: 'degraded_performance', new_status: 'operational' }],
      ['monitoring', { code, old_status: 'partial_outage', new_status: 'degraded_performance' }],
      ['identified', { code, old_status: 'major_outage', new_status: 'partial_outage' }],
      ['investigating', { code, old_status: 'operational', new_status: 'major_outage' }],
    ]);
  });

  it('sorts the updates, and takes the postmortem out of them', async () => {
    const { importId } = await world.read();

    const incidents = await world.listDocuments(importId, ImportItemKind.incident);
    const slow = incidents.find(({ id }) => id === 'cm0checkoutslow0000000000');
    expect(slow?.incident_updates.map(({ body, display_at }) => [display_at, body])).toEqual([
      ['2026-12-03T12:43:11.520Z', 'The checkout is quick again.'],
      ['2026-12-03T12:40:25.555Z', 'The checkout answers slowly.'],
      ['2026-12-03T12:39:40.124Z', ''],
      ['2026-12-03T12:38:52.203Z', 'The checkout answers slowly.'],
    ]);
    expect(slow).toMatchObject({
      ...{ status: 'resolved', impact: 'none', created_at: '2026-12-03T12:38:52.203Z' },
      postmortem_body: '<p>A full disk slowed the checkout down.</p>',
      postmortem_published_at: '2026-12-03T12:43:24.206Z',
    });
  });

  it('leaves behind what the public page does not show', async () => {
    const { incidents, outages } = readInstatusAccount();
    const isHidden = ({ visibilityState }: IJsonObject): boolean => visibilityState !== 'PUBLISHED';
    const hiddenTexts = [
      ...incidents
        .filter(isHidden)
        .flatMap((incident) => [
          ...[incident.id, incident.name],
          ...listRows(incident, 'updates').flatMap(({ id, message }) => [id, message]),
        ]),
      ...outages.filter(isHidden).map(({ id }) => id),
    ].map(String);
    expect(hiddenTexts).toHaveLength(12);

    const { importId } = await world.read();
    const staged = JSON.stringify(await world.readRows());
    const facts = await world.readFacts(importId);
    const result = await world.importAll();

    expect(facts.left.hiddenEventCount).toBe(2);
    const model = await world.readPublicModel();
    const everything = [staged, ...[facts, result, model].map((one) => JSON.stringify(one))];
    for (const text of hiddenTexts) {
      for (const one of everything) expect(one, text).not.toContain(text);
    }
    expect(staged).toContain('Checkout is slow');
  });

  it('leaves an incident behind that does not say who may see it', async () => {
    const [first, second] = ['cm0checkoutslow0000000000', 'cm0forty00000000000000000'];
    await openWith((account) => {
      changeRow(account.incidents, first, { visibilityState: undefined });
      changeRow(account.incidents, second, { visibilityState: 'DRAFT' });
    });

    const { importId } = await world.read();

    const incidents = await world.listDocuments(importId, ImportItemKind.incident);
    const ids = incidents.map(({ id }) => id);
    expect(ids).not.toContain(first);
    expect(ids).not.toContain(second);
    expect((await world.readFacts(importId)).left.hiddenEventCount).toBe(4);
  });

  it('keeps no summary, no member and no secret address', async () => {
    await world.read();

    const rows = JSON.stringify(await world.readRows());
    const account = JSON.stringify(readInstatusAccount());
    const secrets = [
      'A summary that Instatus',
      '@automation.example.com',
      'cm0memberrobin',
      'user',
    ];
    for (const text of secrets) {
      expect(account, text).toContain(text);
      expect(rows, text).not.toContain(text);
    }
    expect(rows).not.toContain(instatusStandInKey);
  });

  it('writes the colour with six digits', async () => {
    const readColour = async (brandColor: JsonValue): Promise<string | undefined> => {
      await openWith((account) => changeRow(account.pages, pageId, { brandColor }));
      const { importId } = await world.read();
      return (await world.listDocuments(importId, ImportItemKind.page))[0]?.css_link_color;
    };

    expect(await readColour('#111')).toBe('111111');
    expect(await readColour('#DFE0E1')).toBe('DFE0E1');
    expect(await readColour('rgba(51, 177, 126, 1)')).toBe('33b17e');
    // One that can be seen through is none here. It stays as it is, to be named.
    expect(await readColour('rgba(51, 177, 126, 0.5)')).toBe('rgba(51, 177, 126, 0.5)');
    expect(await readColour(null)).toBe('');
  });

  it('says since when a component is down that no incident names', async () => {
    await openWith((account) => {
      account.incidents = [];
      account.outages = account.outages.map((outage) => ({ ...outage, incident: null }));
    });

    const { importId } = await world.read();

    const components = await world.listDocuments(importId, ImportItemKind.component);
    // The list does not say when a component of a group was changed. The outage that goes on does.
    expect(components.find(({ name }) => name === 'South Mooring')).toMatchObject({
      ...{ status: 'partial_outage', updated_at: '2026-12-03T11:31:43.719Z' },
    });
  });

  it('gives the report what Instatus does not say, and what stays there', async () => {
    await openWith((account) => {
      changeRow(account.pages, pageId, {
        ...{ cssGlobal: 'body {}', htmlAboveFooter: '<p>Hello</p>' },
        translations: { name: { en: 'Larkmoor', de: 'Larkmoor' } },
        logoUrl: 'https://instatus.com/images/logo.png',
      });
      const [notice] = account.notices;
      account.notices.push({ ...notice, id: 'cm0noticehidden0000000000', isHidden: true });
      changeRow(account.maintenances, 'cm0maintcoming00000000000', { recurrence: 'WEEKLY' });
      account.metrics = [
        { id: 'cm0metric0000000000000000', name: { default: 'Tide', en: 'Tide' } },
        { id: 'cm0metric1000000000000000', name: 'Wind' },
      ];
    });

    const facts = await world.readFacts((await world.read()).importId);

    expect(facts.left).toEqual({
      hiddenEventCount: 2,
      keptEvents: { count: 0, names: [] },
      unknownThings: { count: 0, names: [] },
      unprovenMaintenances: { count: 1, names: ['Moving the buoy'] },
      keptMaintenances: { count: 0, names: [] },
      hiddenComponents: { count: 0, names: [] },
      keptComponents: { count: 0, names: [] },
      unprovenPostmortems: { count: 0, names: [] },
      keptPostmortems: { count: 0, names: [] },
      notices: { count: 1, names: ['The harbour has new hours'] },
      ownPercentages: { count: 1, names: ['Lantern flickers'] },
      repeatedMaintenances: { count: 1, names: ['Changing the lamp'] },
      notGiven: [ImportSubject.timeZone, ImportSubject.peopleWhoLeft],
    });
    expect(facts.zoneId).toBeNull();
    expect(facts.metrics.names).toEqual(['Tide', 'Wind']);
    expect(facts.page).toMatchObject({
      ...{ time_zone: null, headline: null, page_description: null, hidden_from_search: null },
      ...{ allow_email_subscribers: null, allow_rss_atom_feeds: null },
      notes: {
        customCode: ['cssGlobal', 'htmlAboveFooter'],
        ...{ otherLanguages: ['de'], usualImages: ['logoUrl'] },
      },
    });
    // It is Instatus's own picture, not the team's.
    expect(facts.page.transactional_logo.original_url).toBe('');
  });
});

describe('InstatusSourceReader: what it cannot read (F50, task 1908)', () => {
  it('names a thing with a state nobody knows', async () => {
    await openWith((account) => {
      const { components, incidents, maintenances, templates } = account;
      changeRow(components, 'cm0fog0000000000000000000', { status: 'FOGGY' });
      changeRow(incidents, 'cm0forty00000000000000000', { status: 'PONDERING' });
      const overlap = 'cm0overlap000000000000000';
      const [first, ...others] = listRows(findRow(incidents, overlap), 'updates');
      changeRow(incidents, overlap, { updates: [{ ...first, status: 'PONDERING' }, ...others] });
      // A private one is counted, and never named.
      changeRow(incidents, 'cm0privatepast00000000000', { status: 'PONDERING' });
      changeRow(maintenances, 'cm0maintpast0000000000000', { status: 'PAUSED' });
      changeRow(templates, 'cm0templateincident000000', { type: 'NOTE' });
    });

    const { importId } = await world.read();

    const { left } = await world.readFacts(importId);
    expect(left.unknownThings).toEqual({
      count: 5,
      names: [
        ...['Fog Relay', 'Lantern flickers', 'Harbour lamp dim', 'Repainting the pier'],
        'Gate stuck',
      ],
    });
    expect(left.hiddenEventCount).toBe(2);
    const incidents = await world.listDocuments(importId, ImportItemKind.incident);
    expect(incidents.map(({ name }) => name)).not.toContain('Harbour lamp dim');
    expect(await world.listDocuments(importId, ImportItemKind.template)).toHaveLength(1);
  });

  it.each<[string, string, (account: IInstatusAccount) => void]>([
    [
      'an id that could not be the name of a file',
      `/v1/${pageId}/incidents?per_page=100&page=1, field id`,
      ({ incidents }): void => {
        changeRow(incidents, 'cm0forty00000000000000000', { id: '../../wrong' });
      },
    ],
    [
      'an update without its time',
      `/v1/${pageId}/incidents?per_page=100&page=1, field updates.started`,
      ({ incidents }): void => {
        const id = 'cm0forty00000000000000000';
        const [first] = listRows(findRow(incidents, id), 'updates');
        changeRow(incidents, id, { updates: [{ ...first, started: 'wrong' }] });
      },
    ],
    [
      'an outage that does not say whether it is over',
      `/v1/${pageId}/outages?per_page=100&page=1, field to`,
      ({ outages }): void => {
        changeRow(outages, 'cm0other03400000000000000', { to: undefined });
      },
    ],
    [
      'an outage of a kind that nobody knows',
      `/v1/${pageId}/outages?per_page=100&page=1, field status`,
      ({ outages }): void => {
        changeRow(outages, 'cm0other03400000000000000', { status: 'wrong' });
      },
    ],
    [
      'a component of a group without its id',
      `/v2/${pageId}/components?per_page=100&page=1, field children.id`,
      ({ components }): void => {
        changeRow(components, moorings, { children: [{ name: 'wrong' }] });
      },
    ],
    [
      'a page that does not say for whom it is',
      '/v2/pages?per_page=100&page=1, field pageType',
      ({ pages }): void => {
        changeRow(pages, pageId, { pageType: null, name: 'wrong' });
      },
    ],
  ])('stops at %s, and says what to do', async (_name, place, change) => {
    await openWith(change);

    const failure = await readFailure();

    expect(failure.problem).toBe(SourceProblem.formUnknown);
    expect(failure.message).toContain(`(HTTP 200 for ${place})`);
    expect(failure.message).not.toContain('wrong');
    expect(failure.explanation).toBe(
      'Instatus gave something in a form that this release does not know, and none of that came over. Update stainlex, and start the import again.',
    );
    // Not even the good rows beside it are kept.
    const [, list = ''] = /\/(\w+)\?/.exec(place) ?? [];
    const kinds = new Map([
      ['incidents', ImportItemKind.incident],
      ['outages', ImportItemKind.outage],
      ['components', ImportItemKind.component],
      ['pages', ImportItemKind.page],
    ]);
    const kept = (await world.readRows()).map(({ kind }) => kind);
    expect(kept).not.toContain(kinds.get(list));
  });

  it('stops when a list is no list', async () => {
    for (const body of [{ error: null }, [null], ['cm0']]) {
      answerList('components', { status: 200, body });
      expect((await readFailure()).problem).toBe(SourceProblem.formUnknown);
    }
  });

  it('says which of the key, its role and the page is wrong', async () => {
    const refusals = readInstatusFixture<IInstatusRefusals>('refusals');
    const cases = [
      [refusals.badKey, SourceProblem.keyRefused],
      [refusals.otherPage, SourceProblem.pageMissing],
      [refusals.roleMetrics, SourceProblem.roleRefused],
      [refusals.undocumentedAddress, SourceProblem.formUnknown],
      [{ status: 403, body: { error: { code: 'ip_not_allowed' } } }, SourceProblem.keyRefused],
    ] as const;
    for (const [answer, problem] of cases) {
      answerList('incidents', answer);
      const failure = await readFailure();
      expect(failure.problem).toBe(problem);
      expect(failure.message).not.toContain(instatusStandInKey);
    }
  });

  it('goes on without a list that the role of the key may not read, and says so', async () => {
    const { importId, isComplete } = await world.read();

    expect(isComplete).toBe(true);
    expect((await world.readFacts(importId)).refusedLists).toEqual([ImportItemKind.metric]);
  });

  it('stages nothing that readers do not see, of no text', async () => {
    const hide = (text: JsonValue | undefined): string =>
      `${text as string}<!-- secret --><i hidden>secret</i><? secret ?><i popover>secret</i>`;
    const hideUpdates = (row: IJsonObject): IJsonObject => ({
      ...row,
      name: `${row.name as string} <!-- secret -->`,
      updates: listRows(row, 'updates').map((one) => ({
        ...one,
        messageHtml: hide(one.messageHtml),
      })),
    });
    await openWith((account) => {
      account.incidents = account.incidents.map(hideUpdates);
      account.maintenances = account.maintenances.map(hideUpdates);
      account.templates = account.templates.map((one) => ({
        ...one,
        messageHtml: hide(one.messageHtml),
      }));
      account.components = account.components.map((one) => ({
        ...{ ...one, descriptionHtml: hide(one.descriptionHtml), description: 'secret' },
      }));
    });

    await world.read();

    expect(JSON.stringify(await world.readRows())).not.toContain('secret');
  });

  it('comes to an end when a list has none', async () => {
    world.instatus.answerFirst = (path): IStandInAnswer | null => {
      // So that the test ends without the rule too.
      if (world.instatus.paths.length > 40) return { status: 401, body: {} };
      return path.includes('/incidents?')
        ? { status: 200, body: world.instatus.account.incidents }
        : null;
    };

    expect((await readFailure()).problem).toBe(SourceProblem.listEndless);
    expect(world.instatus.paths.length).toBeLessThan(20);
  });

  it('goes on without a list that the page can do without when it has no end, and says so', async () => {
    const { templates } = world.instatus.account;
    world.instatus.answerFirst = (path): IStandInAnswer | null => {
      if (world.instatus.paths.length > 60) return { status: 401, body: {} };
      return path.includes('/templates?') ? { status: 200, body: templates } : null;
    };

    const { importId, isComplete } = await world.read();

    expect(isComplete).toBe(true);
    const { endlessLists, refusedLists } = await world.readFacts(importId);
    expect(endlessLists).toEqual([ImportItemKind.template]);
    expect([...refusedLists].sort()).toEqual(
      [ImportItemKind.metric, ImportItemKind.template].sort(),
    );
    const kinds = (await world.readRows()).map(({ kind }) => kind);
    expect(kinds).not.toContain(ImportItemKind.template);
    expect(kinds).toContain(ImportItemKind.notice);
    const report = await world.importer.previews.createReport(importId);
    const line = report?.lines.find(({ subject }) => subject === ImportSubject.refusedLists);
    expect(line).toMatchObject({
      title: 'What Instatus did not give',
      text: 'The same rows came again and again, without an end, so nothing of it was taken: Templates. Your key or your plan there does not allow the others.',
      count: 2,
    });
  });
});
