import { describe, expect, it } from 'vitest';

import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';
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
    expect(await refused('again2', 'http://other.example.com')).toBe(
      ChangeRefusal.linkedAddressUnusable,
    );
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
    const { target } = await world.linkedPages.add(describeRequest('add2'), describeAddresses(2));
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
    const { target } = await world.linkedPages.add(describeRequest('add4'), describeAddresses(1));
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
    const { target } = await world.linkedPages.add(describeRequest('add5'), describeAddresses(1));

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
