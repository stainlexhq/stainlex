import { expect, it } from 'vitest';

import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import { ChangeLogService } from '../services/change-log.service.js';
import {
  appendToName,
  describeChange,
  insertPage,
  type IStatusStoreDatabases,
  openEmptyServers,
  openTwoServers,
  readEverything,
  readRevision,
  seededRevision,
  startMs,
} from './status-store-fixture.spec-support.js';

/** The tests of statements that fail. */
function defineFailingBatchTests(databases: IStatusStoreDatabases): void {
  it('lets no batch past a log row whose revision is not the next one', async () => {
    const { database, first } = await openTwoServers(databases);
    const before = await readEverything(first);
    const changeLog = new ChangeLogService(first.reader);
    const work = insertPage('other');

    // The guard is alone here: in a content write, the check at the end would fail such a batch as well.
    for (const revision of [seededRevision, seededRevision + 2]) {
      const record = { ...describeChange('c1'), atMs: startMs, revision, replacedTexts: [] };
      await expect(
        database.writeBatch([changeLog.toGuardedInsert(record, 'mark'), work]),
      ).rejects.toThrow('NOT NULL constraint failed: change.guard');
    }

    expect(await readEverything(first)).toEqual(before);
  });

  it.each<[string, IStatusStatement]>([
    ['fails', { sql: "INSERT INTO incident (id) VALUES ('half')", values: [] }],
    ['moves the revision itself', { sql: 'UPDATE page SET revision = 9', values: [] }],
    ['deletes the page', { sql: 'DELETE FROM page', values: [] }],
  ])('leaves nothing behind when the last statement of a plan %s', async (_, lastStatement) => {
    const { first } = await openTwoServers(databases);
    const before = await readEverything(first);
    const contentWrite = appendToName(describeChange('c1'));

    await expect(
      first.contentWrites.write({
        ...contentWrite,
        plan: async (context) => {
          const plan = await contentWrite.plan(context);
          return { ...plan, statements: [...plan.statements, lastStatement] };
        },
      }),
    ).rejects.toThrow('constraint failed');

    expect(await readEverything(first)).toEqual(before);
  });
}

/** The test of plans that would write without a trace. */
function defineUntracedPlanTests(databases: IStatusStoreDatabases): void {
  it.each([
    'DELETE FROM change',
    'delete from"Change"',
    "INSERT OR REPLACE INTO change (id) VALUES ('c1')",
    'WITH old AS (SELECT 1) UPDATE change SET guard = 1',
    'UPDATE main.change SET guard = 1',
    'DROP TABLE change',
  ])('refuses a plan with the statement %s', async (sql) => {
    const { first } = await openTwoServers(databases);
    const before = await readEverything(first);

    await expect(
      first.contentWrites.write({
        change: describeChange('c1'),
        seenRevision: null,
        plan: () => Promise.resolve({ statements: [{ sql, values: [] }], replacedTexts: [] }),
      }),
    ).rejects.toThrow('A plan writes no log row');

    expect(await readEverything(first)).toEqual(before);
  });
}

/** The tests of plans that refuse, and of pages that do not exist. */
function defineRefusedPlanTests(databases: IStatusStoreDatabases): void {
  it('gives the reason of a plan that refuses, and leaves nothing behind', async () => {
    const { first } = await openTwoServers(databases);
    const before = await readEverything(first);
    const refusal = new Error('not allowed');

    await expect(
      first.contentWrites.write({
        ...appendToName(describeChange('c1')),
        plan: () => Promise.reject(refusal),
      }),
    ).rejects.toBe(refusal);

    expect(await readEverything(first)).toEqual(before);
  });

  it('writes to a page only if it exists or the same write creates it', async () => {
    const { first } = await openEmptyServers(databases);
    const before = await readEverything(first);
    const change = describeChange('c1');

    await expect(first.contentWrites.write(appendToName(change))).rejects.toThrow(
      'NOT NULL constraint failed: change.guard',
    );
    expect(await readEverything(first)).toEqual(before);

    const record = await first.contentWrites.write({
      change,
      seenRevision: null,
      plan: () => Promise.resolve({ statements: [insertPage()], replacedTexts: [] }),
    });
    expect([record.revision, await readRevision(first)]).toEqual([1, 1]);
  });
}

/**
 * The tests of batches that must leave nothing behind (F50, design part 1 §4.2).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineWholeBatchTests(databases: IStatusStoreDatabases): void {
  defineFailingBatchTests(databases);
  defineUntracedPlanTests(databases);
  defineRefusedPlanTests(databases);
}
