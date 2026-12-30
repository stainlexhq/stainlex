import { expect, it } from 'vitest';

import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusDatabase } from '../ports/status-database.port.js';
import { createStatusContentServices } from '../status-content.module.js';
import { createStatusStore } from '../status-store.module.js';
import { type IStop, ProcessSwitch } from './process-switch.spec-support.js';
import { buildClockwork } from './status-clock-fixture.spec-support.js';
import { describeRequest } from './status-components-fixture.spec-support.js';
import { countRows, describeOpening, say } from './status-incidents-fixture.spec-support.js';
import { CountingRandom, type IStatusStoreDatabases } from './status-store-fixture.spec-support.js';
import {
  addPerson,
  addUpdate,
  type ITellingServers,
  openIncident,
  openTellingServers,
  publishAll,
  readDeliveries,
  readNotices,
  toId,
} from './status-telling-fixture.spec-support.js';

/** How many people a small and a large page have. */
const crowds = [80, 10_000];

/** What the plan of the fan-out does for each person: it looks up one row by its whole key, in each of these tables. */
const lookupsByPerson = [
  /^SEARCH suppression .*\(addressHash=\?\)$/,
  /^SEARCH subscriberComponent .*\(subscriberId=\? AND componentId=\?\)$/,
];

/** Who is to be told of what on the page of {@link openWithNews}. */
const all = ['one1 to ada', 'one1 to ben', 'two1 to ada', 'two1 to ben'];

/** A statement that no database takes. */
const impossible: IStatusStatement = { sql: 'INSERT INTO lease (id) VALUES (NULL)', values: [] };

/** A connection that fails each batch behind its first statements, as a crash in the middle of one does. */
class BreakingDatabase implements IStatusDatabase {
  /** How many statements the longest batch had. */
  longestBatch = 0;

  constructor(
    private readonly database: IStatusDatabase,
    private readonly afterStatement: number,
  ) {}

  readAll<TRow>(statement: IStatusStatement): Promise<TRow[]> {
    return this.database.readAll<TRow>(statement);
  }

  writeBatch(statements: readonly IStatusStatement[]): Promise<number[]> {
    this.longestBatch = Math.max(this.longestBatch, statements.length);
    return this.database.writeBatch([...statements.slice(0, this.afterStatement), impossible]);
  }

  backUp(): Promise<Uint8Array> {
    return this.database.backUp();
  }
}

/** Opens a page with two subscribers and two incidents they are to be told of. */
async function openWithNews(databases: IStatusStoreDatabases): Promise<ITellingServers> {
  const servers = await openTellingServers(databases);
  await addPerson(servers, 'ada');
  await addPerson(servers, 'ben', { componentIds: [servers.componentId] });
  await openIncident(servers, 'one');
  await openIncident(servers, 'two');
  await publishAll(servers.database);
  return servers;
}

/** Runs the release in a process that is killed at one of its writes; gives whether it was. */
async function releaseAndDie(servers: ITellingServers, stop: IStop): Promise<boolean> {
  const processSwitch = new ProcessSwitch(stop);
  const { firstClock, gate } = servers;
  const database = processSwitch.wrapDatabase(servers.database);
  const { noticeRelease } = buildClockwork(database, firstClock, gate);
  await noticeRelease.releaseDue('page').catch((error: unknown) => {
    if (!processSwitch.isStopped) throw error;
  });
  return processSwitch.isStopped;
}

/** The tests of a process that dies while it makes deliveries. */
function defineReleaseStopTests(databases: IStatusStoreDatabases): void {
  it('goes on after a stop at every write, and has each delivery once', async () => {
    for (const isWritten of [false, true]) {
      let atWrite = 0;
      let isStopped = true;
      while (isStopped) {
        atWrite += 1;
        const servers = await openWithNews(databases);
        isStopped = await releaseAndDie(servers, { atWrite, isWritten });
        const doneCount = Math.min(isWritten ? atWrite : atWrite - 1, 2);
        expect(await readDeliveries(servers)).toHaveLength(2 * doneCount);
        await servers.secondClockwork.noticeRelease.releaseDue('page');
        expect(await readDeliveries(servers)).toEqual(all);
      }
      // One write for each notice, and a third that never comes.
      expect(atWrite).toBe(3);
    }
  });

  it('leaves nothing of a batch that stops behind any of its statements', async () => {
    const servers = await openWithNews(databases);
    const { database, firstClock, firstClockwork, gate } = servers;
    for (const afterStatement of [0, 1, 2]) {
      const breaking = new BreakingDatabase(database, afterStatement);
      const { noticeRelease } = buildClockwork(breaking, firstClock, gate);
      await expect(noticeRelease.releaseDue('page')).rejects.toThrow();
      expect(breaking.longestBatch).toBe(2);
      expect(await readDeliveries(servers)).toEqual([]);
    }
    await firstClockwork.noticeRelease.releaseDue('page');
    expect(await readDeliveries(servers)).toEqual(all);
  });
}

/** Opens one incident, the same with each call, over a connection that a test has its hand in. */
async function openWith(
  database: IStatusDatabase,
  { componentId, firstClock }: ITellingServers,
): Promise<void> {
  const parts = { clock: firstClock, random: new CountingRandom(3) };
  const { incidents } = createStatusContentServices(createStatusStore(database, parts), parts);
  const ids = { id: toId('crash'), updateId: toId('crash1') };
  const components = [say(componentId, 'major_outage')];
  const opening = describeOpening('investigating', { ...ids, components });
  await incidents.open(describeRequest('crash'), opening);
}

/** The test of a process that dies while it writes the cause. */
function defineCauseStopTest(databases: IStatusStoreDatabases): void {
  it('never has an update without its notice, or a notice without its update', async () => {
    const servers = await openTellingServers(databases);
    const { database, first } = servers;
    let longestBatch = 1;
    for (let afterStatement = 0; afterStatement <= longestBatch; afterStatement += 1) {
      const breaking = new BreakingDatabase(database, afterStatement);
      await expect(openWith(breaking, servers)).rejects.toThrow();
      expect(await countRows(first, 'incidentUpdate', 'true')).toBe(0);
      expect(await readNotices(servers)).toEqual([]);
      ({ longestBatch } = breaking);
    }
    expect(longestBatch).toBeGreaterThan(5);

    await openWith(database, servers);
    await openWith(database, servers);
    expect(await countRows(first, 'incidentUpdate', 'true')).toBe(1);
    expect(await readNotices(servers)).toHaveLength(1);
  });
}

/** Adds many people. Of each eight, three have the whole page, three `componentId`, one another one, and one is unconfirmed. */
async function addCrowd(servers: ITellingServers, peopleCount: number): Promise<void> {
  const { componentId, database, otherComponentId } = servers;
  await database.writeBatch([
    {
      sql: `WITH RECURSIVE number(value) AS (SELECT 0 UNION ALL SELECT value + 1 FROM number WHERE value < ?1 - 1)
  INSERT INTO subscriber (id, pageId, channel, address, addressHash, state, isWholePage, linkToken, createdAt, consentJson)
  SELECT 'p' || value, 'page', 'email', '', value, CASE value % 8 WHEN 7 THEN 'unconfirmed' ELSE 'active' END,
    value % 8 < 3, value, 0, '{}' FROM number`,
      values: [peopleCount],
    },
    {
      sql: `INSERT INTO subscriberComponent (subscriberId, componentId)
  SELECT id, CASE CAST(addressHash AS INTEGER) % 8 WHEN 6 THEN ?2 ELSE ?1 END FROM subscriber WHERE isWholePage = 0`,
      values: [componentId, otherComponentId],
    },
  ]);
}

/** A connection that keeps the statements of each batch. */
function recordBatches(
  database: IStatusDatabase,
  batches: Array<readonly IStatusStatement[]>,
): IStatusDatabase {
  return {
    readAll: <TRow>(statement: IStatusStatement): Promise<TRow[]> =>
      database.readAll<TRow>(statement),
    writeBatch: (statements): Promise<number[]> => {
      batches.push(statements);
      return database.writeBatch(statements);
    },
    backUp: (): Promise<Uint8Array> => database.backUp(),
  };
}

/** @returns the steps by which the database makes the deliveries of a notice. */
async function readFanOutPlan(
  database: IStatusDatabase,
  { sql, values }: IStatusStatement,
): Promise<string[]> {
  const plan = await database.readAll<{ detail: string }>({
    sql: `EXPLAIN QUERY PLAN ${sql}`,
    values,
  });
  return plan.map(({ detail }) => detail);
}

/** Tells everybody of two updates, the second one with the deliveries of the first there. Gives the batches it took. */
async function tellTwice(
  servers: ITellingServers,
): Promise<ReadonlyArray<readonly IStatusStatement[]>> {
  const { database, firstClock, gate } = servers;
  const batches: Array<readonly IStatusStatement[]> = [];
  const { noticeRelease } = buildClockwork(recordBatches(database, batches), firstClock, gate);
  const id = await openIncident(servers, 'first');
  await publishAll(database);
  await noticeRelease.releaseDue('page');
  await addUpdate(servers, id, 'second');
  await publishAll(database);
  await noticeRelease.releaseDue('page');
  return batches;
}

/** The tests of a page with many people. They count the work and not the time, which another program can use up. */
function defineCrowdTests(databases: IStatusStoreDatabases): void {
  it('makes one delivery each for a page of 10,000 people, with two servers at once', async () => {
    const servers = await openTellingServers(databases);
    await addCrowd(servers, 10_000);
    await openIncident(servers, 'large');
    await publishAll(servers.database);

    const both = [servers.firstClockwork, servers.secondClockwork];
    await Promise.all(both.map(({ noticeRelease }) => noticeRelease.releaseDue('page')));

    expect(await countRows(servers.first, 'delivery', "state = 'waiting'")).toBe(7500);
  });

  it('does as much for each person on a large page as on a small one', async () => {
    for (const peopleCount of crowds) {
      const servers = await openTellingServers(databases);
      await addCrowd(servers, peopleCount);
      const batches = await tellTwice(servers);

      expect(await countRows(servers.first, 'delivery', 'true')).toBe(2 * peopleCount * (6 / 8));
      expect(batches.map(({ length }) => length)).toEqual([2, 2]);
      const [insert] = batches[1] ?? [];
      const plan = insert === undefined ? [] : await readFanOutPlan(servers.database, insert);
      for (const lookup of lookupsByPerson)
        expect(plan).toContainEqual(expect.stringMatching(lookup));
      expect(plan.filter((step) => step.includes(' delivery '))).toEqual([]);
      expect(plan.filter((step) => step.startsWith('SCAN '))).toEqual([
        expect.stringMatching(/^SCAN json_each /),
        expect.stringMatching(/^SCAN json_each /),
      ]);
      // The two lists of the incident's components are made once, and not for each person.
      expect(plan.filter((step) => step.includes('LIST SUBQUERY'))).toEqual([
        expect.stringMatching(/^LIST SUBQUERY/),
        expect.stringMatching(/^LIST SUBQUERY/),
      ]);
    }
  });
}

/**
 * The tests of a crash, of two servers and of many people (F50, design part 2 §10.2).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineTellingStopTests(databases: IStatusStoreDatabases): void {
  defineReleaseStopTests(databases);
  defineCauseStopTest(databases);
  defineCrowdTests(databases);
}
