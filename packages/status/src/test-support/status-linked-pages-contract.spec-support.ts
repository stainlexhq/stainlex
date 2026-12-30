import { describe, expect, it } from 'vitest';

import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';
import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusContentServices } from '../interfaces/i-status-content-services.js';
import { createStatusContentServices } from '../status-content.module.js';
import { describeRequest } from './status-components-fixture.spec-support.js';
import {
  CountingRandom,
  type IStatusStoreDatabases,
  type ITwoServers,
  openTwoServers,
} from './status-store-fixture.spec-support.js';

/** What the tests count: the page's revision and the lines of its change log. */
interface IMarksRow {
  revision: number;
  changeCount: number;
}

/** The addresses of `count` pages that are not the same. */
function describeAddresses(count: number): Array<{ name: string; url: string }> {
  return Array.from({ length: count }, (_value, place) => ({
    name: `Supplier ${String(place)}`,
    url: `https://status${String(place)}.example.com`,
  }));
}

/** Two servers on a page, with the services of the first. */
interface ILinkedPageWorld extends ITwoServers, IStatusContentServices {}

/** Opens a page and the services of the first server. */
async function openWorld(databases: IStatusStoreDatabases): Promise<ILinkedPageWorld> {
  const servers = await openTwoServers(databases);
  const parts = { clock: servers.firstClock, random: new CountingRandom(5) };
  return { ...servers, ...createStatusContentServices(servers.first, parts) };
}

/** @returns why a change was refused; `undefined` when it was made. */
async function readRefusal(change: Promise<unknown>): Promise<ChangeRefusal | undefined> {
  return change.then(
    () => undefined,
    (error: unknown) => (error instanceof ChangeRefusedException ? error.refusal : undefined),
  );
}

/** Adds lines that must be added, and gives the change. */
async function addLines(
  world: ILinkedPageWorld,
  changeId: string,
  entries: Parameters<ILinkedPageWorld['linkedPages']['add']>[1],
): Promise<IChangeRecord> {
  const record = await world.linkedPages.add(describeRequest(changeId), entries);
  if (record === null) throw new Error('nothing was added');
  return record;
}

/** @returns the page's revision and how many lines its change log has. */
async function readMarks({ first }: ITwoServers): Promise<IMarksRow> {
  const [row] = await first.reader.readAll<IMarksRow>({
    sql: 'SELECT (SELECT revision FROM page) AS revision, (SELECT count(*) FROM change) AS changeCount',
    values: [],
  });
  if (row === undefined) throw new Error('the page is missing');
  return row;
}

/** @returns the statement that writes what a read found of a line, as the reader of task 1854 will. */
function describeRead(linkedPageId: string, state: string): IStatusStatement {
  return {
    sql: `INSERT INTO linkedPageRead (linkedPageId, state, stateSince, readAt, triedAt) VALUES (?1, ?2, 5, 5, 5)
  ON CONFLICT (linkedPageId) DO UPDATE SET state = excluded.state`,
    values: [linkedPageId, state],
  };
}

/** Counts the rows of a table that a condition keeps. */
async function count({ first }: ITwoServers, table: string, condition = '1'): Promise<number> {
  const rows = await first.reader.readAll({
    sql: `SELECT 1 FROM ${table} WHERE ${condition}`,
    values: [],
  });
  return rows.length;
}

/**
 * The list of other status pages, the hub (F50, hub design H3.1): what changes it and how it stays whole.
 *
 * @param adapterName - the adapter under test, for the suite's title.
 * @param databases - opens the adapter's databases.
 */
export function describeStatusLinkedPagesContract(
  adapterName: string,
  databases: IStatusStoreDatabases,
): void {
  describe(`linked pages on ${adapterName} (F50, task 1851)`, () => {
    defineAddTests(databases);
    defineChangeTests(databases);
    defineEditTests(databases);
    defineEntryTests(databases);
    defineReadTests(databases);
  });
}

/** The tests of adding lines. */
function defineAddTests(databases: IStatusStoreDatabases): void {
  const open = (): Promise<ILinkedPageWorld> => openWorld(databases);
  it('adds twenty pages in one write with one line in the log', async () => {
    const world = await open();
    const before = await readMarks(world);

    await world.linkedPages.add(describeRequest('add20'), describeAddresses(20));

    const after = await readMarks(world);
    expect(after.changeCount).toBe(before.changeCount + 1);
    expect(after.revision).toBe(before.revision + 1);
    const lines = await world.linkedPages.list('page');
    expect(lines.map(({ position }) => position)).toEqual(Array.from({ length: 20 }, (_v, i) => i));
    expect(lines.map(({ url }) => url)).toEqual(describeAddresses(20).map(({ url }) => url));
    expect(lines[0]).toMatchObject({ groupName: null, isRead: true, logoKey: null });
  });

  it('refuses the same address twice and the hundred and first page', async () => {
    const world = await open();
    await world.linkedPages.add(describeRequest('add1'), [
      { name: 'One', url: 'https://status.example.com/some/path' },
    ]);
    const refused = async (id: string, url: string): Promise<ChangeRefusal | undefined> => {
      const added = world.linkedPages.add(describeRequest(id), [{ name: 'Again', url }]);
      return added.then(
        () => undefined,
        (error: unknown) => (error instanceof ChangeRefusedException ? error.refusal : undefined),
      );
    };

    expect(await refused('again1', 'STATUS.example.com')).toBe(ChangeRefusal.linkedAddressTaken);
    expect(await refused('again2', 'intranet')).toBe(ChangeRefusal.linkedAddressUnusable);
    await world.linkedPages.add(describeRequest('fill'), describeAddresses(99));
    expect(await refused('last', 'https://last.example.com')).toBe(
      ChangeRefusal.linkedPagesTooMany,
    );
    expect(await world.linkedPages.list('page')).toHaveLength(100);
  });
}

/** The tests of removing and renaming. */
function defineChangeTests(databases: IStatusStoreDatabases): void {
  const open = (): Promise<ILinkedPageWorld> => openWorld(databases);

  it('deletes a page with what was read of it', async () => {
    const world = await open();
    const { target } = await addLines(world, 'add2', describeAddresses(2));
    const [, second] = await world.linkedPages.list('page');
    await world.first.outsideWrites.write([
      describeRead(target.id, 'operational'),
      describeRead(second?.id ?? '', 'majorOutage'),
      {
        sql: `INSERT INTO notice (id, pageId, subjectKind, subjectId, kind, occasion, isByPerson, detailJson, createdAt)
VALUES ('n1', 'page', 'linkedPage', ?1, 'statusChange', 'o1', 0, '{}', 0)`,
        values: [target.id],
      },
    ]);

    await world.linkedPages.remove(describeRequest('remove'), target.id);

    expect((await world.linkedPages.list('page')).map(({ id }) => id)).toEqual([second?.id]);
    expect((await world.linkedPages.listReads('page')).map((read) => read.linkedPageId)).toEqual([
      second?.id,
    ]);
    expect(await count(world, 'notice')).toBe(0);
    await expect(
      world.database.readAll({ sql: 'PRAGMA foreign_key_check', values: [] }),
    ).resolves.toEqual([]);
  });

  it('renames a group on every page that has it', async () => {
    const world = await open();
    await world.linkedPages.add(describeRequest('add3'), [
      { name: 'A', url: 'a.example.com', groupName: 'Suppliers' },
      { name: 'B', url: 'b.example.com' },
      { name: 'C', url: 'c.example.com', groupName: 'Suppliers' },
    ]);

    await world.linkedPages.renameGroup(describeRequest('rename'), 'Suppliers', 'Vendors');

    const lines = await world.linkedPages.list('page');
    expect(lines.map(({ groupName }) => groupName)).toEqual(['Vendors', null, 'Vendors']);
    await expect(
      world.linkedPages.renameGroup(describeRequest('rename2'), 'Suppliers', 'Again'),
    ).rejects.toThrow(/does not exist/);
  });
}

/** The tests of what the reads do to the list. */
function defineReadTests(databases: IStatusStoreDatabases): void {
  const open = (): Promise<ILinkedPageWorld> => openWorld(databases);

  it('changes no revision when a read is written', async () => {
    const world = await open();
    const { target } = await addLines(world, 'add4', describeAddresses(1));
    const before = await readMarks(world);

    await world.first.outsideWrites.write([describeRead(target.id, 'degraded')]);
    await world.first.outsideWrites.write([describeRead(target.id, 'operational')]);

    expect(await readMarks(world)).toEqual(before);
    expect(await world.linkedPages.listReads('page')).toMatchObject([
      { linkedPageId: target.id, state: 'operational' },
    ]);
  });

  it('lets a notice be about a linked page', async () => {
    const world = await open();
    const { target } = await addLines(world, 'add5', describeAddresses(1));

    await world.first.outsideWrites.write([
      {
        sql: `INSERT INTO notice (id, pageId, subjectKind, subjectId, kind, occasion, isByPerson, detailJson, createdAt)
VALUES ('n1', 'page', 'linkedPage', ?1, 'statusChange', 'o1', 0, '{}', 0)`,
        values: [target.id],
      },
    ]);

    expect(await count(world, 'notice', "subjectKind = 'linkedPage'")).toBe(1);
  });
}

/** The tests of changing, ordering and what is logged. */
function defineEditTests(databases: IStatusStoreDatabases): void {
  const open = (): Promise<ILinkedPageWorld> => openWorld(databases);
  it('drops what was read of the old address when the address changes, and only then', async () => {
    const world = await open();
    const { target } = await addLines(world, 'a', describeAddresses(2));
    await world.first.outsideWrites.write([describeRead(target.id, 'operational')]);

    await world.linkedPages.change(describeRequest('c1'), target.id, { name: 'Renamed' });
    expect(await world.linkedPages.listReads('page')).toHaveLength(1);
    await world.linkedPages.change(describeRequest('c2'), target.id, {
      url: 'https://new.example.com/x',
    });

    expect(await world.linkedPages.listReads('page')).toEqual([]);
    const [changed] = await world.linkedPages.list('page');
    expect(changed).toMatchObject({ name: 'Renamed', url: 'https://new.example.com' });
  });

  it('refuses a change to an address that another line has, and lets a line keep its own', async () => {
    const world = await open();
    const { target } = await addLines(world, 'a', [
      { name: 'One', url: 'one.example.com' },
      { name: 'Two', url: 'two.example.com' },
    ]);

    const taken = world.linkedPages.change(describeRequest('c1'), target.id, {
      url: 'https://TWO.example.com/path',
    });
    expect(await readRefusal(taken)).toBe(ChangeRefusal.linkedAddressTaken);
    await world.linkedPages.change(describeRequest('c2'), target.id, { url: 'one.example.com' });
  });

  it('puts the lines in the order given, and the ones it was not told of after them', async () => {
    const world = await open();
    await world.linkedPages.add(describeRequest('a'), describeAddresses(4));
    const ids = (await world.linkedPages.list('page')).map(({ id }) => id);
    const [a, b, c, d] = ids;

    await world.linkedPages.order(describeRequest('o1'), [d ?? '', b ?? '']);

    const listed = (await world.linkedPages.list('page')).map(({ id }) => id);
    expect(listed).toEqual([d, b, a, c]);
    expect(await readRefusal(world.linkedPages.order(describeRequest('o2'), ['gone']))).toBe(
      ChangeRefusal.orderOutdated,
    );
  });

  it('logs the address as it is saved, never as it was typed', async () => {
    const world = await open();
    const typed = 'HTTP://Status.Example.com/path?token=secret';

    const added = await addLines(world, 'a', [{ name: 'One', url: typed }]);
    const changed = await world.linkedPages.change(describeRequest('c'), added.target.id, {
      url: 'https://other.example.com/?token=secret',
    });

    expect(JSON.stringify([added, changed])).not.toContain('secret');
    expect(added.writtenTexts).toEqual([{ name: 'addresses', text: 'https://status.example.com' }]);
  });
}

/** The tests of what an entry may say. */
function defineEntryTests(databases: IStatusStoreDatabases): void {
  const open = (): Promise<ILinkedPageWorld> => openWorld(databases);
  it('adds nothing and logs nothing for no entries', async () => {
    const world = await open();
    const before = await readMarks(world);

    await expect(world.linkedPages.add(describeRequest('a'), [])).resolves.toBeNull();

    expect(await readMarks(world)).toEqual(before);
  });

  it('takes an entry whose switch is left undefined as one that is read', async () => {
    const world = await open();

    await world.linkedPages.add(describeRequest('a'), [
      { name: 'One', url: 'one.example.com', isRead: undefined, groupName: undefined },
    ]);

    expect(await world.linkedPages.list('page')).toMatchObject([{ isRead: true, groupName: null }]);
  });

  it('refuses a group that is blank or too long, on add, change and rename', async () => {
    const world = await open();
    const entry = { name: 'One', url: 'one.example.com' };
    const long = 'g'.repeat(5000);
    await world.linkedPages.add(describeRequest('a'), [{ ...entry, groupName: 'Suppliers' }]);
    const [line] = await world.linkedPages.list('page');
    const id = line?.id ?? '';

    expect(
      await readRefusal(
        world.linkedPages.add(describeRequest('b'), [
          { name: 'Two', url: 'two.example.com', groupName: '  ' },
        ]),
      ),
    ).toBe(ChangeRefusal.nameMissing);
    expect(
      await readRefusal(
        world.linkedPages.add(describeRequest('c'), [
          { name: 'Two', url: 'two.example.com', groupName: long },
        ]),
      ),
    ).toBe(ChangeRefusal.nameTooLong);
    expect(
      await readRefusal(world.linkedPages.change(describeRequest('d'), id, { groupName: '' })),
    ).toBe(ChangeRefusal.nameMissing);
    expect(
      await readRefusal(world.linkedPages.change(describeRequest('e'), id, { groupName: long })),
    ).toBe(ChangeRefusal.nameTooLong);
    expect(
      await readRefusal(world.linkedPages.renameGroup(describeRequest('f'), 'Suppliers', long)),
    ).toBe(ChangeRefusal.nameTooLong);
    await world.linkedPages.change(describeRequest('g'), id, { groupName: null });
  });
}
