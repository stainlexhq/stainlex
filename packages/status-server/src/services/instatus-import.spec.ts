import { ChangeActorKind } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportSubject } from '../enums/import-subject.enum.js';
import { OldSubscriberChoice } from '../enums/old-subscriber-choice.enum.js';
import type { IJsonObject } from '../interfaces/i-json-value.js';
import {
  instatusPerson,
  listPeople as createPeople,
} from '../test-support/instatus-people-world.spec-support.js';
import { describeImportResult } from './describe-import.function.js';
import { ImportStandingService } from './import-standing.service.js';
import {
  readInstatusAccount,
  readInstatusFixture,
} from '../test-support/instatus-stand-in.spec-support.js';
import { InstatusWorld } from '../test-support/instatus-world.spec-support.js';

/** What `components.json` of the old public page says. */
interface IInstatusPublicComponents {
  components: IJsonObject[];
}

const fogRelay = 'cm0fog0000000000000000000';

const moorings = 'cm0group00000000000000000';

/** A component that is not in the list. */
const stayedThere = 'cm0stayed0000000000000000';

const dayMs = 86_400_000;

let world: InstatusWorld;

beforeEach(async () => {
  world = await InstatusWorld.open();
});

afterEach(() => world.close());

/** @returns the days on which the Fog Relay was down by what was read, each with its seconds of major and of partial outage. */
async function listDownDays(importId: string): Promise<Array<Array<string | number | null>>> {
  const ranges = await world.listDocuments(importId, ImportItemKind.uptime);
  return ranges
    .filter(({ componentId }) => componentId === fogRelay)
    .filter(({ majorSeconds, partialSeconds }) => majorSeconds !== 0 || partialSeconds !== 0)
    .map(({ firstDay, majorSeconds, partialSeconds }) => [firstDay, majorSeconds, partialSeconds]);
}

describe('an import from Instatus (F50, task 1908)', () => {
  it('shows what Instatus shows while an incident is open', async () => {
    await world.importAll();

    const { components, events, groups } = await world.readPublicModel();
    const groupIds = groups.map(({ id }) => id);
    const { components: shownThere } =
      readInstatusFixture<IInstatusPublicComponents>('public-components');
    const expected = shownThere
      .filter(({ id }) => !groupIds.includes(id as string))
      .map(({ name, status }) => [name, status]);
    expect(expected).toHaveLength(7);
    expect(
      components.map(({ name, shownStatus }) => [
        name,
        shownStatus.replaceAll('_', '').toUpperCase(),
      ]),
    ).toEqual(expected);
    expect(new Map(events.map(({ name, state }) => [name, state]))).toEqual(
      new Map([
        ['Checkout is slow', 'resolved'],
        ['Fog bell rang twice', 'monitoring'],
        ['Lantern slow to light', 'identified'],
        ['South rope loose', 'investigating'],
        ['Lantern flickers', 'resolved'],
        ['Harbour lamp dim', 'resolved'],
        ['Harbour gate stuck', 'resolved'],
        ['Repainting the pier', 'completed'],
        // Its start is past, and Instatus still calls it planned.
        ['Oiling the winch', 'scheduled'],
        ['Changing the lamp', 'scheduled'],
      ]),
    );
    const slow = events.find(({ name }) => name === 'Checkout is slow');
    expect(slow?.postmortem?.text).toBe('A full disk slowed the checkout down.');
  });

  it('ends a maintenance when it was really over, and announces it before it began', async () => {
    await world.importAll();

    const { events } = await world.readPublicModel();
    const pier = events.find(({ name }) => name === 'Repainting the pier');
    expect(pier).toMatchObject({
      scheduledForMs: Date.parse('2026-11-28T02:00:00Z'),
      scheduledUntilMs: Date.parse('2026-11-28T03:00:00Z'),
      resolvedAtMs: Date.parse('2026-11-28T03:30:00Z'),
    });
    // The first one was typed in five days later.
    expect(pier?.updates.map(({ state }) => state)).toEqual([
      ...['completed', 'in_progress', 'scheduled'],
    ]);
  });

  it('ends a maintenance at its real end when no update says so', async () => {
    const account = readInstatusAccount();
    account.maintenances = account.maintenances.map((one) => ({
      ...one,
      updates: ((one.updates ?? []) as readonly IJsonObject[]).filter(
        ({ status }) => status !== 'COMPLETED',
      ),
    }));
    await world.close();
    world = await InstatusWorld.open(account);

    await world.importAll();

    const { events } = await world.readPublicModel();
    expect(events.find(({ name }) => name === 'Repainting the pier')).toMatchObject({
      ...{ state: 'completed', resolvedAtMs: Date.parse('2026-11-28T03:30:00Z') },
    });
  });

  it('changes nothing when it imports the same once more', async () => {
    await world.importAll();
    const { components, events } = await world.readPublicModel();
    world.access.clock.advance(60_000);

    const { added, refreshed } = await world.importAll();

    expect({ added, refreshed }).toEqual({ added: [], refreshed: [] });
    const again = await world.readPublicModel();
    expect(again.events).toEqual(events);
    expect(again.components.map(({ shownStatus }) => shownStatus)).toEqual(
      components.map(({ shownStatus }) => shownStatus),
    );
  });

  it('works all days out anew in another time zone', async () => {
    // Without a page here it is UTC: 23:00 to 23:40 in full, and from then to 00:30 in part.
    expect(await listDownDays((await world.read()).importId)).toEqual([
      ['2026-11-23', 2_400, 1_200],
      ['2026-11-24', 0, 1_800],
    ]);
    await world.importAll();
    const change = {
      ...{ id: 'zone', pageId: 'cm0larkmoorpage0000000000' },
      actor: { kind: ChangeActorKind.member, id: 'member000001' },
    };
    await world.contents.pageSettings.change(
      { seenRevision: null, change },
      { timeZone: 'Asia/Tokyo' },
    );

    const { importId } = await world.read();

    // In Tokyo all of it was on the morning of the 24th.
    expect(await listDownDays(importId)).toEqual([['2026-11-24', 2_400, 3_000]]);
    const ranges = await world.listDocuments(importId, ImportItemKind.uptime);
    const dayCount = ranges
      .filter(({ componentId }) => componentId === fogRelay)
      .map(({ firstDay, lastDay }) => (Date.parse(lastDay) - Date.parse(firstDay)) / dayMs + 1)
      .reduce((sum, count) => sum + count, 0);
    expect(dayCount).toBe(90);
  });

  it('works the days of a finished reading out anew without asking again', async () => {
    const { importId } = await world.read();
    await world.importer.pages.write(importId);
    const { database } = world.access.server;
    await database.writeBatch([{ sql: "UPDATE page SET timeZone = 'Asia/Tokyo'", values: [] }]);
    world.instatus.paths.length = 0;
    // An outage that goes on ends at the reading: later days are worked out here.
    world.access.clock.advance(3 * dayMs);

    const again = await world.read();

    expect(again.importId).toBe(importId);
    // Only whether the key may read the people by now.
    const asked = world.instatus.paths.filter((path) => !path.startsWith('/v2/pages'));
    expect(asked.filter((path) => !path.includes('/subscribers?'))).toEqual([]);
    expect(await listDownDays(importId)).toEqual([['2026-11-24', 2_400, 3_000]]);
    const ranges = await world.listDocuments(importId, ImportItemKind.uptime);
    expect(
      ranges
        .map(({ lastDay }) => lastDay)
        .sort()
        .at(-1),
    ).toBe('2026-12-02');
  });
});

describe('an import from Instatus with its people (F50, task 1909)', () => {
  /** @returns every row of the page, its people, its change log and what the imports noted. */
  async function readTables(): Promise<object[][]> {
    const tables = ['page', 'componentGroup', 'component', 'componentDay', 'incident', 'template'];
    const people = ['subscriber', 'subscriberComponent', 'suppression', 'importedRow', 'change'];
    const { reader } = world.access.server.store;
    return Promise.all(
      [...tables, ...people, 'notice', 'delivery'].map((table) =>
        reader.readAll<object>({ sql: `SELECT * FROM ${table} ORDER BY 1, 2`, values: [] }),
      ),
    );
  }

  /** @returns each person with their state and what they hear of. */
  async function listPeople(): Promise<string[]> {
    const rows = await world.access.server.store.reader.readAll<{ line: string }>({
      sql: `SELECT replace(address, '@example.com', '') || ' ' || state || ' ' || CASE isWholePage WHEN 1 THEN 'everything' ELSE COALESCE((
    SELECT group_concat(name, ', ' ORDER BY name) FROM subscriberComponent JOIN component ON component.id = componentId
    WHERE subscriberId = subscriber.id), 'nothing') END AS line FROM subscriber ORDER BY address`,
      values: [],
    });
    return rows.map(({ line }) => line);
  }

  it('brings them with the first, takes out who is missing with the second, and changes nothing with the third', async () => {
    const { account } = world.instatus;
    const people = [
      instatusPerson('ada'),
      instatusPerson('bob', { all: false, components: [moorings] }),
      instatusPerson('cyd', { all: false, components: [fogRelay, stayedThere] }),
      instatusPerson('dan', { all: false, components: [stayedThere] }),
      instatusPerson('eli', { email: null, phone: '+44 20 7946 0000' }),
    ].map((person) => ({ ...person }));
    account.people = people;

    const first = await world.importAll(OldSubscriberChoice.keep);

    expect(first.isFirst).toBe(true);
    expect(
      first.added.find(({ subject }) => subject === ImportSubject.emailSubscribers)?.count,
    ).toBe(4);
    expect(await listPeople()).toEqual([
      ...['+442079460000 held everything', 'ada active everything'],
      ...['bob active North Mooring, South Mooring', 'cyd active Fog Relay', 'dan active nothing'],
    ]);
    const asked = world.instatus.paths.filter((path) => !path.startsWith('/v2/pages'));
    expect(asked[0]).toContain('/subscribers?status=confirmed&per_page=1&');
    expect(asked.at(-1)).toContain('/subscribers?status=confirmed&per_page=100&');

    account.people = people.filter(({ id }) => id !== 'bob');
    world.access.clock.advance(60_000);
    const second = await world.importAll();

    expect(second.added).toMatchObject([{ title: '1 person who left', count: 1 }]);
    expect(second.refreshed).toEqual([]);
    expect(await listPeople()).toEqual([
      ...['+442079460000 held everything', 'ada active everything'],
      ...['cyd active Fog Relay', 'dan active nothing'],
    ]);
    const before = await readTables();
    world.access.clock.advance(60_000);

    const { added, refreshed } = await world.importAll();

    expect({ added, refreshed }).toEqual({ added: [], refreshed: [] });
    expect(await readTables()).toEqual(before);
    // Nobody was written to.
    expect(before.slice(-2)).toEqual([[], []]);
  });

  it('reads the page afresh when another key can read the people of an import that stopped', async () => {
    const { signal } = new AbortController();
    const { keep } = OldSubscriberChoice;
    const { database } = world.access.server;
    const { writer } = world.importer;
    const refused = await world.read();
    await database.writeBatch([
      {
        sql: "CREATE TRIGGER broken BEFORE INSERT ON incident BEGIN SELECT RAISE(ABORT, 'broken'); END",
        values: [],
      },
    ]);
    await expect(writer.write(refused.importId, keep, signal)).rejects.toThrow('broken');
    await database.writeBatch([{ sql: 'DROP TRIGGER broken', values: [] }]);

    world.instatus.account.people = createPeople(250).map((person) => ({ ...person }));
    const stop = new AbortController();
    world.onRequest = (path): void => {
      if (path.includes('/subscribers') && path.includes('page=2')) stop.abort();
    };
    const partial = await world.read(stop.signal);
    expect(partial.isComplete).toBe(false);
    await expect(writer.write(partial.importId, keep, signal)).rejects.toMatchObject({
      code: 'importNotRead',
    });
    const { clock, server } = world.access;
    const standing = await new ImportStandingService(server.store.reader, clock).find();
    expect(standing).toMatchObject({ stage: 'reading', importId: partial.importId });

    world.onRequest = (): void => undefined;
    const { importId } = await world.read();
    // Nobody has answered for these people: the answer before was given while none of them was known.
    await expect(writer.write(importId, null, signal)).rejects.toMatchObject({
      code: 'importQuestionOpen',
    });
    const result = await writer.write(importId, keep, signal);
    if (result === null) throw new Error('The import was stopped.');
    const said = describeImportResult(result);
    expect(said).toContain('250 email subscribers');
    expect(said).not.toContain('Your subscribers stay at Instatus');
    expect(
      await server.store.reader.readAll({ sql: 'SELECT 1 FROM subscriber', values: [] }),
    ).toHaveLength(250);
  }, 60_000);

  it('imports the rest when the key may not read them, as the recorded one', async () => {
    const { isFirst, lines } = await world.importAll();

    expect(isFirst).toBe(true);
    expect(
      lines.find(({ subject }) => subject === ImportSubject.refusedSubscribers)?.text,
    ).toContain('Make a key with the role Member');
    expect(await listPeople()).toEqual([]);
    const asked = world.instatus.paths.filter((path) => path.includes('/subscribers?'));
    expect(asked).toHaveLength(1);
  });
});
