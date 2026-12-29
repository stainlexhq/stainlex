import type { IClock, IRandom } from '@stainlex/writer-kit';

import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import type { IChange } from '../interfaces/i-change.js';
import type { IContentWrite } from '../interfaces/i-content-write.js';
import type { IContentWritePlan } from '../interfaces/i-content-write-plan.js';
import type { IPageRevisionRow } from '../interfaces/i-page-revision-row.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { IStatusDatabase } from '../ports/status-database.port.js';
import { SchemaStepService } from '../services/schema-step.service.js';
import { createStatusStore } from '../status-store.module.js';
import { holdToD1Limits } from './d1-limits.spec-support.js';

/** How a database's spec gives the store's contract its databases; the spec closes and deletes them itself. */
export interface IStatusStoreDatabases {
  /** Opens one new database without a table through two connections, as two servers would have it. */
  openTwice(): Promise<[IStatusDatabase, IStatusDatabase]>;
}

/** Two servers on one database that holds a page with two incidents. */
export interface ITwoServers {
  /** The first server's connection. */
  database: IStatusDatabase;
  /** The first server's store. */
  first: IStatusStore;
  /** The second server's store, on a connection of its own. */
  second: IStatusStore;
  /** The first server's clock. */
  firstClock: SettableClock;
  /** The second server's clock. */
  secondClock: SettableClock;
}

/** A table's name. */
interface ITableNameRow {
  name: string;
}

/** An incident's name. */
interface IIncidentNameRow {
  name: string;
}

/** The instant at which the clocks start. */
export const startMs = Date.UTC(2026, 11, 29);

/** The page's revision after {@link openTwoServers}. */
export const seededRevision = 1;

/** A clock that stands still until a test moves it. */
export class SettableClock implements IClock {
  /** The present instant, in milliseconds since 1970. */
  nowMs = startMs;

  now(): Date {
    return new Date(this.nowMs);
  }
}

/** Gives the same numbers in every run, and two holders different ones. */
export class CountingRandom implements IRandom {
  /** @param state - the seed, 1 or more. */
  constructor(private state = 1) {}

  nextFloat(): number {
    this.state = (this.state * 48_271) % 2_147_483_647;
    return this.state / 2_147_483_647;
  }
}

/** @returns a change of the member `anna` to incident `outage`, with parts replaced. */
export function describeChange(id: string, parts: Partial<IChange> = {}): IChange {
  return {
    id,
    pageId: 'page',
    actor: { kind: ChangeActorKind.member, id: 'anna' },
    action: 'rename',
    target: { kind: ChangeTargetKind.incident, id: 'outage' },
    writtenTexts: [{ name: 'name', text: id }],
    ...parts,
  };
}

/** @returns the insert of an open incident. */
function insertIncident(id: string): IStatusStatement {
  return {
    sql: `INSERT INTO incident (id, pageId, kind, state, name, impact, origin, startedAt, createdAt, updatedAt)
  VALUES (?1, 'page', 'incident', 'investigating', '', 'major', 'person', ?2, ?2, ?2)`,
    values: [id, startMs],
  };
}

/** @returns the insert of a page; the tests' own unless another id is given. */
export function insertPage(id = 'page'): IStatusStatement {
  return {
    sql: "INSERT INTO page (id, name, timeZone, settingsJson, suppressionKey) VALUES (?1, 'Acme', 'UTC', '{}', 'k')",
    values: [id],
  };
}

/** Reads the name of the incident a change is about. */
export async function readIncidentName(
  { reader }: Pick<IStatusStore, 'reader'>,
  id: string,
): Promise<string> {
  const [row] = await reader.readAll<IIncidentNameRow>({
    sql: 'SELECT name FROM incident WHERE id = ?1',
    values: [id],
  });
  return row?.name ?? 'absent';
}

/**
 * Describes a write that appends the change's id to its incident's name, so a lost or doubled write shows in the name.
 *
 * @param change - the change.
 * @param seenRevision - what its maker saw.
 * @returns the write.
 */
export function appendToName(change: IChange, seenRevision: number | null = null): IContentWrite {
  return {
    change,
    seenRevision,
    plan: async ({ reader, atMs }): Promise<IContentWritePlan> => {
      const oldName = await readIncidentName({ reader }, change.target.id);
      return {
        statements: [
          {
            sql: 'UPDATE incident SET name = ?2, updatedAt = ?3 WHERE id = ?1',
            values: [change.target.id, `${oldName}[${change.id}]`, atMs],
          },
        ],
        replacedTexts: [{ name: 'name', text: oldName }],
      };
    },
  };
}

/** Reads the page's revision; 0 when there is no page. */
export async function readRevision({ reader }: IStatusStore): Promise<number> {
  const [row] = await reader.readAll<IPageRevisionRow>({
    sql: "SELECT revision FROM page WHERE id = 'page'",
    values: [],
  });
  return row?.revision ?? 0;
}

/** Reads the names of the database's own tables. */
export async function readTableNames({ reader }: IStatusStore): Promise<string[]> {
  const rows = await reader.readAll<ITableNameRow>({
    sql: "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
    values: [],
  });
  return rows.map((row) => row.name).filter((name) => !/^(?:sqlite_|_cf_|d1_)/.test(name));
}

/** Reads every row of every table, to compare the whole database before and after. */
export async function readEverything(store: IStatusStore): Promise<Map<string, object[]>> {
  const contents = new Map<string, object[]>();
  for (const name of await readTableNames(store)) {
    const rows = await store.reader.readAll<object>({ sql: `SELECT * FROM ${name}`, values: [] });
    contents.set(name, rows);
  }
  return contents;
}

/** Opens two servers on a new database with the schema and nothing else. */
export async function openEmptyServers(databases: IStatusStoreDatabases): Promise<ITwoServers> {
  const [database, secondDatabase] = (await databases.openTwice()).map(holdToD1Limits);
  if (database === undefined || secondDatabase === undefined) throw new Error('no two connections');
  const [firstClock, secondClock] = [new SettableClock(), new SettableClock()];
  await new SchemaStepService(database, firstClock).applyPendingSteps();
  const random = new CountingRandom();
  return {
    database,
    first: createStatusStore(database, { clock: firstClock, random }),
    second: createStatusStore(secondDatabase, { clock: secondClock, random }),
    firstClock,
    secondClock,
  };
}

/** Opens two servers on a page with the incidents `outage` and `slowness`, all made by one content write. */
export async function openTwoServers(databases: IStatusStoreDatabases): Promise<ITwoServers> {
  const servers = await openEmptyServers(databases);
  await servers.first.contentWrites.write({
    change: describeChange('setUp', {
      action: 'setUp',
      target: { kind: ChangeTargetKind.page, id: 'page' },
    }),
    seenRevision: null,
    plan: () =>
      Promise.resolve({
        statements: [insertPage(), insertIncident('outage'), insertIncident('slowness')],
        replacedTexts: [],
      }),
  });
  return servers;
}

/**
 * Lets something happen at the worst moment: after a write has read all it needs, and before its batch runs.
 *
 * @param database - the connection of the write.
 * @param happen - what to do before each batch.
 * @returns the connection, to build a store on.
 */
export function interruptBeforeBatch(
  database: IStatusDatabase,
  happen: () => Promise<unknown>,
): IStatusDatabase {
  return {
    readAll: <TRow>(statement: IStatusStatement): Promise<TRow[]> =>
      database.readAll<TRow>(statement),
    writeBatch: async (statements): Promise<number[]> => {
      await happen();
      return database.writeBatch(statements);
    },
    backUp: (): Promise<Uint8Array> => database.backUp(),
  };
}
