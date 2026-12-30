import { expect, it } from 'vitest';

import {
  outsideContentColumns,
  outsideContentTables,
} from '../constants/outside-content-tables.constant.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import { createStatusStore } from '../status-store.module.js';
import {
  appendToName,
  describeChange,
  interruptBeforeBatch,
  type IStatusStoreDatabases,
  openTwoServers,
  readEverything,
  readRevision,
  readTableNames,
  seededRevision,
  startMs,
} from './status-store-fixture.spec-support.js';

/** A column's name. */
interface IColumnNameRow {
  name: string;
}

/** The insert of a row outside the page content. */
const countSignUp: IStatusStatement = {
  sql: `INSERT INTO rateCount (bucket, windowStart, count) VALUES ('signUp', 0, 1)
  ON CONFLICT (bucket) DO UPDATE SET count = count + 1`,
  values: [],
};

const insertMember: IStatusStatement = {
  sql: "INSERT INTO member (id, name, role, createdAt) VALUES ('ben', 'Ben', 'editor', ?1)",
  values: [startMs],
};

/** The tests of what is written outside the page content. */
function defineAllowedTests(databases: IStatusStoreDatabases): void {
  it('is not disturbed by a write outside the page content', async () => {
    const { database, second, firstClock } = await openTwoServers(databases);
    const attempts: number[] = [];
    const store = createStatusStore(
      interruptBeforeBatch(database, async () => {
        attempts.push(attempts.length);
        await second.outsideWrites.write([countSignUp]);
        await second.outsideWrites.writeLogged(
          describeChange('m1', {
            action: 'invite',
            target: { kind: ChangeTargetKind.member, id: 'ben' },
          }),
          [insertMember],
        );
      }),
      { clock: firstClock, random: { nextFloat: () => 0 } },
    );

    const record = await store.contentWrites.write(
      appendToName(describeChange('c1'), seededRevision),
    );

    expect(attempts).toHaveLength(1);
    expect(record.revision).toBe(seededRevision + 1);
    expect(await readRevision(second)).toBe(seededRevision + 1);
  });

  it('logs a change outside the page content once, with all of it or nothing', async () => {
    const { first, second } = await openTwoServers(databases);
    const target = { kind: ChangeTargetKind.member, id: 'ben' };
    const change = describeChange('m1', { action: 'invite', target });

    const record = await first.outsideWrites.writeLogged(change, [insertMember]);
    const before = await readEverything(first);

    expect(record).toEqual({ ...change, atMs: startMs, revision: null, replacedTexts: [] });
    expect(await second.outsideWrites.writeLogged(change, [insertMember])).toEqual(record);
    await expect(
      first.outsideWrites.writeLogged({ ...change, id: 'm2' }, [insertMember]),
    ).rejects.toThrow('UNIQUE constraint failed: member.id');
    expect(await readEverything(first)).toEqual(before);
  });
}

/** The tests of the bookkeeping columns in the page's own tables. */
function defineBookkeepingTests(databases: IStatusStoreDatabases): void {
  it('writes the bookkeeping columns of page content without moving the revision', async () => {
    const { first } = await openTwoServers(databases);

    const changedRows = await first.outsideWrites.write([
      {
        sql: 'UPDATE incident SET teamRemindersJson = ?2 WHERE id = ?1',
        values: ['outage', '{"open":[3]}'],
      },
      { sql: 'UPDATE component SET isAutomaticTold = 1 WHERE id = ?1', values: ['absent'] },
      { sql: 'UPDATE incidentUpdate SET isTold = 1 WHERE incidentId = ?1', values: ['outage'] },
    ]);

    expect(changedRows).toEqual([1, 0, 0]);
    expect(await readRevision(first)).toBe(seededRevision);
  });

  it('refuses every other column of those tables', async () => {
    const { first } = await openTwoServers(databases);
    const before = await readEverything(first);

    // Another entry here is one somebody opened to writes that are neither guarded nor logged.
    expect([...outsideContentColumns].map(([table, columns]) => [table, ...columns])).toEqual([
      ['incident', 'teamRemindersJson'],
      ['component', 'isAutomaticTold'],
      ['incidentUpdate', 'isTold'],
    ]);
    for (const [table, columns] of outsideContentColumns) {
      const allowed = [...columns].join('');
      const rows = await first.reader.readAll<IColumnNameRow>({
        sql: 'SELECT name FROM pragma_table_info(?1)',
        values: [table],
      });
      const others = rows.map(({ name }) => name).filter((name) => name !== allowed);
      expect(others).toHaveLength(rows.length - 1);
      for (const sql of [
        ...others.map((name) => `UPDATE ${table} SET ${allowed} = 1, ${name} = ${name}`),
        `DELETE FROM ${table}`,
        `INSERT INTO ${table} (id, ${allowed}) VALUES ('x', 1)`,
      ]) {
        await expect(first.outsideWrites.write([{ sql, values: [] }]), sql).rejects.toThrow(
          'ContentWriteService',
        );
      }
    }
    expect(await readEverything(first)).toEqual(before);
  });
}

/** The tests of what is refused there. */
function defineRefusedTests(databases: IStatusStoreDatabases): void {
  it('refuses every table of the page content outside a content write', async () => {
    const { first } = await openTwoServers(databases);
    const before = await readEverything(first);
    const contentTables = (await readTableNames(first)).filter(
      (name) => !outsideContentTables.has(name),
    );

    // A table missing here is one somebody opened to writes that are neither guarded nor logged.
    expect(contentTables).toEqual([
      ...['change', 'component', 'componentCheck', 'componentClaim', 'componentDay'],
      ...['componentGroup', 'componentStatusSpan'],
      ...['incident', 'incidentComponent', 'incidentUpdate', 'linkedPage', 'page', 'schemaStep'],
      'template',
    ]);
    for (const table of contentTables) {
      await expect(
        first.outsideWrites.write([countSignUp, { sql: `DELETE FROM ${table}`, values: [] }]),
      ).rejects.toThrow('ContentWriteService');
    }
    expect(await readEverything(first)).toEqual(before);
  });

  it('refuses to change or delete a log row, also beside a logged change', async () => {
    const { first } = await openTwoServers(databases);
    const before = await readEverything(first);
    const change = describeChange('m1');

    for (const sql of ['DELETE FROM change', "UPDATE change SET actorId = 'ben'"]) {
      const statement: IStatusStatement = { sql, values: [] };
      await expect(first.outsideWrites.write([statement])).rejects.toThrow('the change log');
      await expect(first.outsideWrites.writeLogged(change, [statement])).rejects.toThrow(
        'the change log',
      );
    }

    expect(await readEverything(first)).toEqual(before);
  });

  it('refuses to write through the reader', async () => {
    const { first } = await openTwoServers(databases);
    const before = await readEverything(first);

    for (const sql of ['DELETE FROM incident RETURNING id', 'DROP TABLE incident']) {
      await expect(first.reader.readAll({ sql, values: [] })).rejects.toThrow('Not a query');
    }

    expect(await readEverything(first)).toEqual(before);
  });
}

/**
 * The tests of the line between the page content and the rest (F50, design part 1 §4.2).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineOutsideWriteTests(databases: IStatusStoreDatabases): void {
  defineAllowedTests(databases);
  defineBookkeepingTests(databases);
  defineRefusedTests(databases);
}
