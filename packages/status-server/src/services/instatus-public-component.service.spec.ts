import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GuardedFetchProblem } from '../enums/guarded-fetch-problem.enum.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportSubject } from '../enums/import-subject.enum.js';
import { OldSubscriberChoice } from '../enums/old-subscriber-choice.enum.js';
import { SourceProblem } from '../enums/source-problem.enum.js';
import type { IJsonObject } from '../interfaces/i-json-value.js';
import { instatusPerson } from '../test-support/instatus-people-world.spec-support.js';
import type { HostRule } from '../test-support/fake-guarded-fetch.spec-support.js';
import {
  type IInstatusAccount,
  instatusStandInKey,
  readInstatusAccount,
} from '../test-support/instatus-stand-in.spec-support.js';
import { InstatusWorld } from '../test-support/instatus-world.spec-support.js';

/** Hidden by its own field, though the public list has it. */
const archivedId = 'cm0harbour000000000000000';

/** Not in the public list, and nothing else says so. */
const unlistedId = 'cm0south00000000000000000';

const listAddress = 'https://larkmoor.instatus.com/components.json';

let world: InstatusWorld;

beforeEach(async () => {
  world = await InstatusWorld.open();
});

afterEach(() => world.close());

/** Hides the two components at Instatus. */
function hideTwo(account: IInstatusAccount): void {
  account.components = account.components.map((one) =>
    one.id === archivedId ? { ...one, archivedAt: '2026-12-01T00:00:00.000Z' } : one,
  );
  account.unlistedIds.push(unlistedId);
}

/** Starts again with an account in which two components are hidden. */
async function openWithHidden(change?: (account: IInstatusAccount) => void): Promise<void> {
  const account = readInstatusAccount();
  hideTwo(account);
  change?.(account);
  await world.close();
  world = await InstatusWorld.open(account);
}

/** @returns every row of the page, its change log and what the imports noted. */
async function readTables(): Promise<Array<[string, string[]]>> {
  const { reader } = world.access.server.store;
  const tables = [
    ...['page', 'change', 'componentGroup', 'component', 'componentClaim', 'componentStatusSpan'],
    ...['componentDay', 'incident', 'incidentUpdate', 'incidentComponent', 'template'],
  ];
  return Promise.all(
    tables.map(async (table): Promise<[string, string[]]> => {
      const rows = await reader.readAll<object>({ sql: `SELECT * FROM "${table}"`, values: [] });
      return [table, rows.map((row) => JSON.stringify(row)).toSorted()];
    }),
  );
}

describe('InstatusPublicComponentService (F50, task 1908)', () => {
  it('brings no component over that the public page does not show', async () => {
    await openWithHidden();

    const { importId } = await world.read();
    const { left } = await world.readFacts(importId);
    const staged = await world.listDocuments(importId, ImportItemKind.component);
    const ranges = await world.listDocuments(importId, ImportItemKind.uptime);
    await world.importAll();

    expect(staged).toHaveLength(5);
    expect(staged.every((one) => !one.only_show_if_degraded)).toBe(true);
    expect(ranges.map(({ componentId }) => componentId)).not.toContain(archivedId);
    expect(left.hiddenComponents).toEqual({ count: 2, names: ['Harbour API', 'South Mooring'] });
    expect(left.keptComponents).toEqual({ count: 0, names: [] });
    // Nothing that is written here or shown to readers knows of them.
    const model = JSON.stringify(await world.readPublicModel());
    const tables = JSON.stringify(await readTables());
    for (const id of [archivedId, unlistedId]) {
      expect(model).not.toContain(id);
      expect(tables).not.toContain(id);
    }
  });

  it('takes only the name out of incidents and templates', async () => {
    await openWithHidden();

    await world.importAll();

    const { events } = await world.readPublicModel();
    const listNames = (name: string): string[] | undefined =>
      events.find((event) => event.name === name)?.components.map((one) => one.name);
    expect(listNames('Harbour gate stuck')).toEqual(['Fog Relay']);
    expect(listNames('Harbour lamp dim')).toEqual([]);
    expect(listNames('South rope loose')).toEqual([]);
    const templates = await world.access.server.store.reader.readAll<object>({
      sql: "SELECT componentIdsJson FROM template WHERE name = 'Gate stuck'",
      values: [],
    });
    expect(templates).toEqual([{ componentIdsJson: '[]' }]);
  });

  it('never widens the choice of somebody who chose a hidden one', async () => {
    const fogRelay = 'cm0fog0000000000000000000';
    const chooser = (id: string, components: string[]): IJsonObject => ({
      ...instatusPerson(id, { all: false }),
      components,
    });
    await openWithHidden((account) => {
      account.people = [
        chooser('cm0onlyhidden000000000000', [archivedId, unlistedId]),
        chooser('cm0oneofboth0000000000000', [archivedId, fogRelay]),
        // The group stands for all that is in it, and only the hidden one was chosen.
        chooser('cm0onlyofgroup00000000000', ['cm0group00000000000000000', unlistedId]),
      ];
    });

    const { lines } = await world.importAll(OldSubscriberChoice.keep);

    expect(lines.find(({ subject }) => subject === ImportSubject.goneChoices)).toMatchObject({
      ...{ count: 2, names: [] },
    });
    const { reader } = world.access.server.store;
    expect(
      await reader.readAll({
        sql: "SELECT replace(address, '@example.com', '') AS id, isWholePage FROM subscriber ORDER BY 1",
        values: [],
      }),
    ).toEqual([
      { id: 'cm0oneofboth0000000000000', isWholePage: 0 },
      { id: 'cm0onlyhidden000000000000', isWholePage: 0 },
      { id: 'cm0onlyofgroup00000000000', isWholePage: 0 },
    ]);
    expect(
      await reader.readAll({
        sql: "SELECT replace(address, '@example.com', '') AS subscriberId, componentId FROM subscriberComponent JOIN subscriber ON id = subscriberId",
        values: [],
      }),
    ).toEqual([{ subscriberId: 'cm0oneofboth0000000000000', componentId: fogRelay }]);
  });

  it('keeps one as it is here that is hidden there later', async () => {
    await world.importAll();
    const before = await readTables();
    hideTwo(world.instatus.account);
    world.access.clock.advance(60_000);

    const { left } = await world.readFacts((await world.read()).importId);
    const { added, refreshed } = await world.importAll();

    expect({ added, refreshed }).toEqual({ added: [], refreshed: [] });
    expect(await readTables()).toEqual(before);
    const both = { count: 2, names: ['Harbour API', 'South Mooring'] };
    expect(left.hiddenComponents).toEqual(both);
    expect(left.keptComponents).toEqual(both);
  });

  it('leaves a hidden group behind, and keeps its components that are shown', async () => {
    const group = 'cm0group00000000000000000';
    await openWithHidden((account) => account.unlistedIds.push(group));

    await world.importAll();

    const { components, groups } = await world.readPublicModel();
    expect(groups).toEqual([]);
    expect(components.find(({ name }) => name === 'North Mooring')?.groupId).toBeNull();
  });

  it.each<[string, HostRule]>([
    ['answers 500', (): ReturnType<HostRule> => ({ status: 500 })],
    ['answers with a sign-in page', (): ReturnType<HostRule> => ({ text: '<html></html>' })],
    [
      'leads elsewhere',
      (): ReturnType<HostRule> => ({
        text: '{"components":[]}',
        address: 'https://larkmoor.instatus.com/',
      }),
    ],
    ['does not answer', (): GuardedFetchProblem => GuardedFetchProblem.timedOut],
  ])('stops when the public list %s', async (_name, rule) => {
    world.answerPublicList = rule;

    await expect(world.read()).rejects.toMatchObject({
      problem: SourceProblem.publicPageUnread,
      explanation: expect.stringContaining('Open the page in a private window') as string,
    });

    // Before anything that takes long: the pages, and whether the key may read the people.
    expect(world.instatus.paths.every((path) => /^\/v2\/pages|per_page=1&/.test(path))).toBe(true);
    // It goes on once the list is there.
    world.answerPublicList = null;
    expect((await world.read()).isComplete).toBe(true);
  });

  it('stops when the public list has another form', async () => {
    world.answerPublicList = (): ReturnType<HostRule> => ({ text: '{"parts":[]}' });

    await expect(world.read()).rejects.toMatchObject({ problem: SourceProblem.formUnknown });
  });

  it('asks for the list once, without the key', async () => {
    const stop = new AbortController();
    world.onRequest = (path): void => {
      if (path.includes('/incidents?')) stop.abort();
    };
    await world.read(stop.signal);
    world.onRequest = (): void => undefined;
    await world.read();

    const asked = world.images.requests.filter(({ address }) => address === listAddress);
    expect(asked).toHaveLength(1);
    expect(JSON.stringify(asked)).not.toContain(instatusStandInKey);
    const listed = (await world.readRows()).filter(({ kind }) => kind === ImportItemKind.incident);
    expect(listed.length).toBeGreaterThan(0);
  });

  it('reads the list again when it is too old to be used', async () => {
    const stop = new AbortController();
    world.onRequest = (path): void => {
      if (path.includes('/outages?')) stop.abort();
    };
    await world.read(stop.signal);
    world.onRequest = (): void => undefined;
    world.access.clock.advance(2 * 3_600_000);
    world.instatus.account.unlistedIds.push('cm0cardpayments0000000000');

    const { importId } = await world.read();

    const { left } = await world.readFacts(importId);
    expect(left.hiddenComponents.names).toEqual(['Card payments']);
  });
});
