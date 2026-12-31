import type { IClock } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { schemaStep1 } from '../constants/schema-step-1.constant.js';
import { schemaSteps } from '../constants/schema-steps.constant.js';
import type { ISchemaStep } from '../interfaces/i-schema-step.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusDatabase } from '../ports/status-database.port.js';
import { SchemaStepService } from '../services/schema-step.service.js';
import { holdToD1Limits } from './d1-limits.spec-support.js';

/** How a database's spec gives the contract its databases; the spec closes and deletes them itself. */
export interface IStatusDatabaseFactory {
  /** Opens a new database without a table. */
  openEmpty(): Promise<IStatusDatabase>;
  /** Opens what `backUp` returned as a database of its own; rejects as the adapter does when it refuses to open it. */
  openCopy(bytes: Uint8Array): Promise<IStatusDatabase>;
}

/** A table or index as the database lists it. */
interface INameRow {
  name: string;
}

/** How many rows of one pair a database holds. */
interface IPairRow {
  windowStart: number;
  rowCount: number;
}

/** The tables: the checks page §3, tasks 1722, 1725, 1755 and 1785. */
const tableNames = [
  ...['apiToken', 'change', 'component', 'componentCheck', 'componentClaim', 'componentDay'],
  ...[
    'componentGroup',
    'componentStatusSpan',
    'delivery',
    'emergencyEntry',
    'feedSource',
    'importItem',
    'importedRow',
    'incident',
    'incidentComponent',
  ],
  ...[
    'incidentUpdate',
    'lease',
    'linkedPage',
    'linkedPageRead',
    'mailPause',
    'mailTest',
    'member',
    'memberIdentity',
    'notice',
    'page',
    'publication',
    'rateCount',
  ],
  ...['schemaStep', 'session', 'signInAttempt', 'signal', 'stoppedPart'],
  ...['subscriber', 'subscriberComponent', 'suppression', 'template'],
];

/** The indexes appendix §A names on those tables. */
const indexNames = [
  ...[
    'changeByMark',
    'changeByTime',
    'claimByMaker',
    'claimByTime',
    'deliveryByNewer',
    'deliveryBySubscriber',
    'deliveryDue',
    'incidentByStart',
    'incidentByState',
    'linkedPageByUrl',
  ],
  ...[
    'memberByEmail',
    'openClaim',
    'openNotice',
    'openSpan',
    'spanByTime',
    'subscriberByAddress',
    'unrecordedSuppression',
    'updateByIncident',
  ],
];

/** Pairs written before the copy starts: enough for a copy of several steps. */
const pairsBeforeCopy = 400;

const fixedClock: IClock = { now: () => new Date('2026-12-29T00:00:00.000Z') };

/** @returns a write of one `rateCount` row. */
function insertCount(bucket: string, windowStart: number, count: number): IStatusStatement {
  return {
    sql: 'INSERT INTO rateCount (bucket, windowStart, count) VALUES (?1, ?2, ?3)',
    values: [bucket, windowStart, count],
  };
}

/** @returns two long rows that belong together, so half a batch in a copy shows as a pair of one. */
function insertPair(pairNumber: number): IStatusStatement[] {
  return ['first', 'second'].map((half) =>
    insertCount(`${half}-${String(pairNumber)}-${'x'.repeat(600)}`, pairNumber, 1),
  );
}

/** @returns the names of the schema's tables or indexes, without the database's own. */
async function readNames(database: IStatusDatabase, type: 'table' | 'index'): Promise<string[]> {
  const rows = await database.readAll<INameRow>({
    sql: 'SELECT name FROM sqlite_master WHERE type = ?1 ORDER BY name',
    values: [type],
  });
  return rows.map((row) => row.name).filter((name) => !/^(?:sqlite_|_cf_|d1_)/.test(name));
}

/**
 * Writes pairs for as long as a copy is being made.
 *
 * @param database - the database being copied.
 * @returns the copy, and how many pairs were written meanwhile.
 */
async function backUpWhileWriting(database: IStatusDatabase): Promise<[Uint8Array, number]> {
  const progress = { isCopied: false, pairsWritten: 0 };
  const copying = database.backUp().finally(() => {
    progress.isCopied = true;
  });
  while (!progress.isCopied) {
    await database.writeBatch(insertPair(pairsBeforeCopy + progress.pairsWritten));
    progress.pairsWritten += 1;
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
  return [await copying, progress.pairsWritten];
}

/** @returns a new database with this release's schema. */
async function openWithSchema(factory: IStatusDatabaseFactory): Promise<IStatusDatabase> {
  const database = holdToD1Limits(await factory.openEmpty());
  await new SchemaStepService(database, fixedClock).applyPendingSteps();
  return database;
}

/** The tests of `applyPendingSteps` on the database. */
function defineSchemaTests(factory: IStatusDatabaseFactory): void {
  it('creates every table and index, once', async () => {
    const database = await openWithSchema(factory);
    await new SchemaStepService(database, fixedClock).applyPendingSteps();

    expect(await readNames(database, 'table')).toEqual(tableNames);
    expect(await readNames(database, 'index')).toEqual(indexNames);
    expect(await database.readAll({ sql: 'SELECT * FROM schemaStep', values: [] })).toEqual([
      { version: 1, appliedAt: fixedClock.now().getTime() },
      { version: 2, appliedAt: fixedClock.now().getTime() },
      { version: 3, appliedAt: fixedClock.now().getTime() },
      { version: 4, appliedAt: fixedClock.now().getTime() },
    ]);
  });

  it('says that an upgrade is to come only for a database that is in use', async () => {
    const steps = [...schemaSteps, { version: 5, lastReleaseBefore: '0.9.4', statements: [] }];
    const isPending = (database: IStatusDatabase, known = steps): Promise<boolean> =>
      new SchemaStepService(database, fixedClock, known).isUpgradePending();

    await expect(isPending(await factory.openEmpty())).resolves.toBe(false);
    const database = await openWithSchema(factory);
    await expect(isPending(database, [schemaStep1])).resolves.toBe(false);
    await expect(isPending(database)).resolves.toBe(true);
  });

  it('rolls back a failed schema step and names the version to return to', async () => {
    const database = await openWithSchema(factory);
    const failingStep: ISchemaStep = {
      version: 5,
      lastReleaseBefore: '0.9.4',
      statements: ['CREATE TABLE addedByStep5 (id TEXT)', 'CREATE TABLE component (id TEXT)'],
    };
    const upgrade = new SchemaStepService(database, fixedClock, [...schemaSteps, failingStep]);

    const failure: unknown = await upgrade.applyPendingSteps().catch((error: unknown) => error);

    expect(failure).toMatchObject({ code: 'Status/SchemaStepFailed', exitCode: 1 });
    expect(String(failure)).toContain('Return to stainlex 0.9.4');
    expect(await readNames(database, 'table')).toEqual(tableNames);
    const versions = await database.readAll({
      sql: 'SELECT version FROM schemaStep',
      values: [],
    });
    expect(versions).toEqual([{ version: 1 }, { version: 2 }, { version: 3 }, { version: 4 }]);
  });

  it('refuses to open a database with a newer schema than this release knows', async () => {
    const database = await openWithSchema(factory);
    await database.writeBatch([
      { sql: 'INSERT INTO schemaStep (version, appliedAt) VALUES (?1, ?1)', values: [99] },
    ]);

    const opening = factory.openCopy(await database.backUp());

    await expect(opening).rejects.toMatchObject({
      code: 'Status/DatabaseUnusable',
      message: expect.stringContaining('was written by a newer stainlex') as string,
    });
  });

  it('lets two servers that start together both finish the schema', async () => {
    const database = await factory.openEmpty();
    const services = [1, 2].map(() => new SchemaStepService(database, fixedClock));

    await Promise.all(services.map((service) => service.applyPendingSteps()));

    expect(await readNames(database, 'table')).toEqual(tableNames);
  });
}

/** The tests of `readAll` and `writeBatch`. */
function defineBatchTests(factory: IStatusDatabaseFactory): void {
  it('binds a value by its number, also when a statement uses it twice', async () => {
    const database = await openWithSchema(factory);
    await database.writeBatch([
      {
        sql: 'INSERT INTO rateCount (bucket, count, windowStart) VALUES (?2, ?1, ?1)',
        values: [7, 'a'],
      },
    ]);

    const rows = await database.readAll({
      sql: 'SELECT bucket, windowStart, count FROM rateCount WHERE windowStart = ?1 AND count = ?1',
      values: [7],
    });
    expect(rows).toEqual([{ bucket: 'a', windowStart: 7, count: 7 }]);
  });

  it('counts the rows each statement of a batch changed', async () => {
    const database = await openWithSchema(factory);
    const changedRows = await database.writeBatch([
      insertCount('a', 1, 5),
      insertCount('b', 1, 6),
      { sql: 'UPDATE rateCount SET count = 0 WHERE windowStart = ?1', values: [1] },
      { sql: 'DELETE FROM rateCount WHERE bucket = ?1', values: ['absent'] },
    ]);

    expect(changedRows).toEqual([1, 1, 2, 0]);
  });

  it('rolls back every statement of a batch when one fails', async () => {
    const database = await openWithSchema(factory);
    const batch = [insertCount('a', 1, 1), insertCount('b', 1, 1), insertCount('a', 2, 2)];

    await expect(database.writeBatch(batch)).rejects.toThrow(
      'UNIQUE constraint failed: rateCount.bucket',
    );

    expect(await database.readAll({ sql: 'SELECT * FROM rateCount', values: [] })).toEqual([]);
    expect(await database.writeBatch([insertCount('a', 3, 3)])).toEqual([1]);
  });

  it('refuses a text of two statements, and writes neither', async () => {
    const database = await openWithSchema(factory);
    const twoWrites = `INSERT INTO rateCount (bucket, windowStart, count) VALUES ('b', 1, 1);
  DELETE FROM rateCount`;

    await expect(
      database.writeBatch([insertCount('a', 1, 1), { sql: twoWrites, values: [] }]),
    ).rejects.toThrow('One statement at a time');
    await expect(database.readAll({ sql: 'SELECT 1; SELECT 2', values: [] })).rejects.toThrow(
      'One statement at a time',
    );

    const rows = await database.readAll({ sql: 'SELECT bucket FROM rateCount;', values: [] });
    expect(rows).toEqual([]);
  });

  it('refuses a row whose parent does not exist', async () => {
    const database = await openWithSchema(factory);
    const orphan: IStatusStatement = {
      sql: 'INSERT INTO componentCheck (componentId, checkName) VALUES (?1, ?2)',
      values: ['absent', 'login'],
    };

    await expect(database.writeBatch([orphan])).rejects.toThrow('FOREIGN KEY constraint failed');
  });
}

/** The tests of `backUp`. */
function defineBackUpTests(factory: IStatusDatabaseFactory): void {
  it('gives a whole copy while a write is going on', async () => {
    const database = await openWithSchema(factory);
    await database.writeBatch(
      Array.from({ length: pairsBeforeCopy }, (_, pairNumber) => insertPair(pairNumber)).flat(),
    );

    const [bytes, pairsWritten] = await backUpWhileWriting(database);

    expect(pairsWritten).toBeGreaterThan(0);
    const copy = await factory.openCopy(bytes);
    const pairs = await copy.readAll<IPairRow>({
      sql: 'SELECT windowStart, COUNT(*) AS rowCount FROM rateCount GROUP BY windowStart',
      values: [],
    });
    expect(pairs.length).toBeGreaterThanOrEqual(pairsBeforeCopy);
    expect(pairs.filter((pair) => pair.rowCount !== 2)).toEqual([]);
  });
}

/**
 * What every `IStatusDatabase` must do (F50, design part 1 §4.1): the same tests run on `node:sqlite` and on D1.
 *
 * @param adapterName - the adapter under test, for the suite's title.
 * @param factory - opens the adapter's databases.
 */
export function describeStatusDatabaseContract(
  adapterName: string,
  factory: IStatusDatabaseFactory,
): void {
  describe(`${adapterName} keeps the status database contract (F50, task 1722)`, () => {
    defineSchemaTests(factory);
    defineBatchTests(factory);
    defineBackUpTests(factory);
  });
}
