import { beforeEach, describe, expect, it } from 'vitest';

import { retentionRules } from '../constants/retention-rules.constant.js';
import type { IRetentionRule } from '../interfaces/i-retention-rule.js';
import { RetentionService } from '../services/retention.service.js';
import {
  fillFullDatabase,
  fullDatabasePageId,
  fullDatabaseTimes,
} from './full-database.spec-support.js';
import { type ITestRow, readTables } from './private-strings.spec-support.js';
import {
  type IStatusStoreDatabases,
  type ITwoServers,
  openEmptyServers,
  readEverything,
} from './status-store-fixture.spec-support.js';

/** Why a table has no rule. A new table belongs here, or in `retentionRules`. */
const tablesWithoutRule: ReadonlyMap<string, string> = new Map([
  ...[
    ...['page', 'componentGroup', 'component', 'componentCheck', 'componentStatusSpan'],
    ...['componentClaim', 'componentDay', 'incident', 'incidentComponent', 'incidentUpdate'],
  ].map((table) => [table, 'the page, its history and its uptime stay for ever'] as const),
  ['emergencyEntry', 'without it, a file that is still in emergency/ would be taken in again'],
  ['member', 'the team; an owner ends it, and the change log names it'],
  ['memberIdentity', 'goes by its member'],
  ['apiToken', 'an owner ends it, and the change log names it'],
  ['lease', 'one row for each job'],
  ['publication', 'one row for each page'],
  ['signal', 'one row for each component'],
  ['feedSource', 'one row for each location, and the feed reader deletes it'],
  ['stoppedPart', 'goes when the part works again'],
  ['template', 'the text of the team, until somebody deletes it'],
  ['subscriberComponent', 'goes by its subscriber'],
  ['suppression', 'without it, an old import would bring back whoever has left'],
  ['mailPause', 'one row for each channel, and it goes when mail is sent again'],
  ['mailTest', 'one row for each channel; the address goes when the test passes'],
  ['linkedPage', 'the list of the team, until somebody removes a line'],
  ['linkedPageRead', 'goes by its line'],
  ['importedRow', 'the next import goes by it, however late'],
]);

/** Five years after the full database's incidents, so that all its public history is older than any rule. */
const nowMs = fullDatabaseTimes.plannedEndAt + 5 * 365 * 86_400_000;

type RuleName = keyof typeof retentionRules;

const ruleNames = Object.keys(retentionRules) as RuleName[];

/** The rules by which a row goes by a time of its own. A delivery goes by that of its notice, and has tests of its own. */
const ownTimeRules = ruleNames.filter((name) => name !== 'delivery');

const ruledTables = [...new Set(ruleNames.map((name) => retentionRules[name].table))];

/** The other columns in which no two rows of a table may be the same. */
const uniqueColumns: ReadonlyMap<string, readonly string[]> = new Map([
  ['subscriber', ['addressHash', 'linkToken']],
  ['notice', ['occasion']],
]);

const changeCutoffMs = nowMs - retentionRules.change.keptMs;

let servers: ITwoServers;
let retention: RetentionService;

/**
 * Writes a row like one that is there, but for the columns given. So a column that is added later is filled too.
 *
 * @param table - its table, which has a row.
 * @param values - the columns that are different.
 */
async function insertLike(table: string, values: ITestRow['values']): Promise<void> {
  const [neighbour] = await servers.first.reader.readAll<ITestRow['values']>({
    sql: `SELECT * FROM ${table} LIMIT 1`,
    values: [],
  });
  const row = { ...neighbour, ...values };
  const placeholders = Object.keys(row).map((_column, index) => `?${String(index + 1)}`);
  await servers.database.writeBatch([
    {
      sql: `INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${placeholders.join(', ')})`,
      values: Object.values(row),
    },
  ]);
}

/** Writes a line of the change log about something that is not there any more, unless the values say otherwise. */
function insertChange(
  id: string,
  at: number,
  revision: number | null,
  values: ITestRow['values'] = {},
): Promise<void> {
  const detailJson = JSON.stringify({ revision, writtenTexts: [], replacedTexts: [] });
  return insertLike('change', { targetId: 'gone', ...values, id, at, detailJson });
}

/** Notes which revision of the page is public. */
async function setPublishedRevision(revision: number): Promise<void> {
  await servers.database.writeBatch([
    { sql: 'UPDATE publication SET publishedRevision = ?1', values: [revision] },
  ]);
}

/** @returns the ids of the lines that the test wrote and that are still there. */
async function readLeftChanges(): Promise<string[]> {
  const rows = await servers.first.reader.readAll<{ id: string }>({
    sql: 'SELECT id FROM change WHERE at <= ?1 ORDER BY id',
    values: [nowMs],
  });
  return rows.map(({ id }) => id);
}

/**
 * Writes a row that is exactly so old that it goes, and one that is a millisecond younger.
 *
 * @param name - a rule.
 * @returns the younger one, as the database has it.
 */
async function insertOldAndYoung(name: RuleName): Promise<object[]> {
  const rule: IRetentionRule = retentionRules[name];
  const { table, keyColumn, timeColumn, keptMs, onlyWhere } = rule;
  const goneAt = nowMs - keptMs;
  const insert = (key: string, at: number): Promise<void> =>
    insertLike(table, {
      ...Object.fromEntries((uniqueColumns.get(table) ?? []).map((column) => [column, key])),
      ...(onlyWhere === undefined ? {} : { [onlyWhere.column]: onlyWhere.value }),
      [keyColumn]: key,
      [timeColumn]: at,
    });
  await insert(`old ${name}`, goneAt);
  await insert(`young ${name}`, goneAt + 1);
  return servers.first.reader.readAll<object>({
    sql: `SELECT * FROM ${table} WHERE ${keyColumn} = ?1`,
    values: [`young ${name}`],
  });
}

/** @returns every row of every table as text, each table's in one order. */
async function readSorted(): Promise<Map<string, string[]>> {
  const contents = await readEverything(servers.first);
  return new Map(
    [...contents].map(([table, rows]) => [table, rows.map((row) => JSON.stringify(row)).sort()]),
  );
}

/** The tests of what goes. */
function defineDeletionTests(): void {
  it('deletes one of every kind of old row with all its neighbours present', async () => {
    const tables = await readTables(servers.first.reader);
    expect([...tablesWithoutRule.keys(), ...ruledTables].sort()).toEqual(tables);
    const expected = await readSorted();
    for (const table of tables) expect(expected.get(table), table).not.toHaveLength(0);
    for (const name of ownTimeRules) {
      const { table } = retentionRules[name];
      const young = (await insertOldAndYoung(name)).map((row) => JSON.stringify(row));
      expected.set(table, [...(expected.get(table) ?? []), ...young].sort());
    }

    await expect(retention.deleteOldRows(fullDatabasePageId)).resolves.toBe(false);

    expect(await readSorted()).toEqual(expected);
    const findStrays = { sql: 'PRAGMA foreign_key_check', values: [] };
    await expect(servers.database.readAll(findStrays)).resolves.toEqual([]);
  });

  it('deletes a long list in batches, and says while more is left', async () => {
    const { database, first } = servers;
    await database.writeBatch([
      {
        sql: `WITH RECURSIVE number(value) AS (SELECT 1 UNION ALL SELECT value + 1 FROM number WHERE value < 501)
  INSERT INTO rateCount (bucket, windowStart, count) SELECT 'bucket' || value, 0, 1 FROM number`,
        values: [],
      },
    ]);
    const countOld = async (): Promise<number> =>
      (
        await first.reader.readAll({
          sql: 'SELECT 1 FROM rateCount WHERE windowStart = 0',
          values: [],
        })
      ).length;

    await expect(retention.deleteOldRows(fullDatabasePageId)).resolves.toBe(true);
    expect(await countOld()).toBe(1);
    await expect(retention.deleteOldRows(fullDatabasePageId)).resolves.toBe(false);
    expect(await countOld()).toBe(0);
  });
}

/** The tests of what is kept of subscribers and of what was sent to them. */
function defineSubscriberTests(): void {
  const dayMs = 86_400_000;
  const count = async (table: string, condition: string): Promise<number> =>
    (
      await servers.first.reader.readAll({
        sql: `SELECT 1 FROM ${table} WHERE ${condition}`,
        values: [],
      })
    ).length;

  it('keeps an active subscriber however old, and deletes one who never confirmed with all that is about them', async () => {
    const old = { createdAt: 1, confirmedAt: null, quarantinedAt: 1 };
    for (const state of ['active', 'held', 'unconfirmed']) {
      await insertLike('subscriber', {
        ...{ id: state, state, addressHash: state, linkToken: state },
        ...old,
      });
      await insertLike('subscriberComponent', { subscriberId: state });
      await insertLike('delivery', { subscriberId: state });
      const notice = { id: `about ${state}`, subjectKind: 'subscriber', subjectId: state };
      await insertLike('notice', { ...notice, createdAt: nowMs });
    }

    await retention.deleteOldRows(fullDatabasePageId);

    const isOfStranger = "= 'unconfirmed'";
    expect(await count('subscriber', "id IN ('active', 'held')")).toBe(2);
    expect(await count('notice', "subjectKind = 'subscriber'")).toBe(2);
    for (const [table, column] of [
      ['subscriber', 'id'],
      ['subscriberComponent', 'subscriberId'],
      ['delivery', 'subscriberId'],
      ['notice', 'subjectId'],
    ] as const) {
      expect(await count(table, `${column} ${isOfStranger}`), table).toBe(0);
    }
  });

  it('keeps only the counts of what was sent 30 days ago', async () => {
    const ages = { old: nowMs - 30 * dayMs, counted: 1, young: nowMs - 30 * dayMs + 1 };
    for (const [id, createdAt] of Object.entries(ages)) {
      const countsJson = id === 'counted' ? '{"sent":9}' : null;
      await insertLike('notice', { id, occasion: id, createdAt, countsJson });
    }
    for (const [place, state] of ['sent', 'sent', 'refused'].entries()) {
      const id = `person${String(place)}`;
      await insertLike('subscriber', { id, addressHash: id, linkToken: id });
      for (const noticeId of Object.keys(ages)) {
        await insertLike('delivery', { noticeId, subscriberId: id, state });
      }
    }

    await retention.deleteOldRows(fullDatabasePageId);

    const notices = await servers.first.reader.readAll({
      sql: `SELECT id, countsJson, (SELECT COUNT(*) FROM delivery WHERE noticeId = notice.id) AS rowCount
  FROM notice WHERE id IN ('old', 'counted', 'young') ORDER BY id`,
      values: [],
    });
    expect(notices).toEqual([
      { id: 'counted', countsJson: '{"sent":9}', rowCount: 0 },
      { id: 'old', countsJson: '{"refused":1,"sent":2}', rowCount: 0 },
      { id: 'young', countsJson: null, rowCount: 3 },
    ]);
  });
}

/** The tests of the old lines of the change log that something still goes by. */
function defineChangeLogTests(): void {
  it('keeps the log of a change that is not public yet, and the time of the newest one', async () => {
    await insertChange('revision5', changeCutoffMs - 2, 5);
    await insertChange('revision6', changeCutoffMs - 1, 6);
    await insertChange('newest', changeCutoffMs, 7);
    await insertChange('sessionEnded', changeCutoffMs, null);

    await setPublishedRevision(5);
    await retention.deleteOldRows(fullDatabasePageId);
    expect(await readLeftChanges()).toEqual(['newest', 'revision6']);

    await setPublishedRevision(7);
    await retention.deleteOldRows(fullDatabasePageId);
    expect(await readLeftChanges()).toEqual(['newest']);
  });

  it('keeps the log of an incident that is not over, and of an emergency text that joined one', async () => {
    await insertChange('newest', changeCutoffMs, 7);
    await insertChange('ofOpen', changeCutoffMs - 1, 3, { targetId: 'outage000001' });
    await insertChange('ofResolved', changeCutoffMs - 1, 3, { targetId: 'slowreports1' });
    // The full database has a conflict of this id.
    await insertChange('waiting00001', changeCutoffMs - 1, 3, { targetId: 'slowreports1' });

    await retention.deleteOldRows(fullDatabasePageId);

    expect(await readLeftChanges()).toEqual(['newest', 'ofOpen', 'waiting00001']);
  });

  it('leaves the log of another page alone, and cleans what is of the time before the set-up', async () => {
    await insertChange('other', 1, 1, { pageId: 'another' });
    await insertChange('early', 1, null, { pageId: '' });

    await retention.deleteOldRows(fullDatabasePageId);

    expect(await readLeftChanges()).toEqual(['other']);
  });
}

/**
 * What the clean-up must do on every database (F50, design part 3 §16.4 and §19).
 *
 * @param adapterName - the adapter under test, for the suite's title.
 * @param databases - opens the adapter's databases.
 */
export function describeStatusRetentionContract(
  adapterName: string,
  databases: IStatusStoreDatabases,
): void {
  describe(`old rows go on ${adapterName} (F50, task 1770)`, () => {
    beforeEach(async () => {
      servers = await openEmptyServers(databases);
      servers.firstClock.nowMs = nowMs;
      await fillFullDatabase(servers.database);
      retention = new RetentionService(servers.first, servers.firstClock);
    });

    defineDeletionTests();
    defineSubscriberTests();
    defineChangeLogTests();
  });
}
