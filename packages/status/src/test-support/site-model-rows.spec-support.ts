import { expect, it } from 'vitest';

import type { IStatusDatabase } from '../ports/status-database.port.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { toSiteModelText } from '../services/site-model-text.function.js';
import {
  fillFullDatabase,
  fullDatabasePageId,
  fullDatabaseTimes,
} from './full-database.spec-support.js';
import { dumpDatabase, findPrivateStrings, readTables } from './private-strings.spec-support.js';
import {
  buildModel,
  type ISiteModelDatabases,
  listEventIds,
} from './site-model-fixture.spec-support.js';

const { pastAt, madeAt } = fullDatabaseTimes;

/** Adds a resolved incident that began and ended at one instant. */
async function insertPastIncident(
  database: IStatusDatabase,
  id: string,
  atMs: number,
): Promise<void> {
  await database.writeBatch([
    {
      sql: `INSERT INTO incident (id, pageId, kind, state, name, impact, origin, startedAt, createdAt, updatedAt, resolvedAt)
  VALUES (?1, ?2, 'incident', 'resolved', ?1, 'none', 'person', ?3, ?3, ?3, ?3)`,
      values: [id, fullDatabasePageId, atMs],
    },
  ]);
}

/** Nothing private gets out, and nothing else changes the model. */
export function definePrivacyTests({ openFull, openWithTables }: ISiteModelDatabases): void {
  it('publishes no marked private string from a full database', async () => {
    const database = await openWithTables();
    const marks = await fillFullDatabase(database);
    const found = new Set(findPrivateStrings(await dumpDatabase(database)));

    expect(marks.filter((mark) => !found.has(mark))).toEqual([]);
    expect(findPrivateStrings(toSiteModelText(await buildModel(database)))).toEqual([]);
  });

  it('leaves out drafts, withdrawn and dismissed incidents', async () => {
    const model = await buildModel(await openFull());

    expect(listEventIds(model)).toEqual(['upgrade00001', 'outage000001', 'slowreports1']);
  });

  it('gives the same bytes for the same rows', async () => {
    const first = await openFull();
    const second = await openFull();
    await second.writeBatch([
      { sql: 'CREATE TABLE kept AS SELECT * FROM incidentUpdate ORDER BY id DESC', values: [] },
      { sql: 'DELETE FROM incidentUpdate', values: [] },
      { sql: 'INSERT INTO incidentUpdate SELECT * FROM kept', values: [] },
    ]);
    const text = toSiteModelText(await buildModel(first));

    expect(toSiteModelText(await buildModel(first))).toBe(text);
    expect(toSiteModelText(await buildModel(second))).toBe(text);
  });

  it('is not changed by a new column in any table', async () => {
    const text = toSiteModelText(await buildModel(await openFull()));
    const database = await openWithTables();
    const tables = await readTables(database);
    await database.writeBatch(
      tables.map((table) => ({
        sql: `ALTER TABLE "${table}" ADD COLUMN later TEXT`,
        values: [],
      })),
    );
    await fillFullDatabase(database);

    expect(toSiteModelText(await buildModel(database))).toBe(text);
  });
}

/** Which rows are read, and when. */
export function defineSelectionTests({ openFull }: ISiteModelDatabases): void {
  it('keeps older events only while they are among the 50 newest', async () => {
    const database = await openFull();
    await insertPastIncident(database, 'longago00001', madeAt);
    expect(listEventIds(await buildModel(database))).toContain('longago00001');

    for (let count = 0; count < 50; count += 1) {
      await insertPastIncident(database, `recent${String(count)}`, pastAt - count);
    }
    const ids = listEventIds(await buildModel(database));

    expect(ids).not.toContain('longago00001');
    expect(ids).toHaveLength(53);
  });

  it('reads again when the page changes while it is read', async () => {
    const database = await openFull();
    let isChanged = false;
    const reader: IStatusReader = {
      readAll: async <TRow>(statement: Parameters<IStatusReader['readAll']>[0]) => {
        const rows = await database.readAll<TRow>(statement);
        if (!isChanged && statement.sql.includes('FROM componentGroup')) {
          isChanged = true;
          await database.writeBatch([
            { sql: "UPDATE componentGroup SET name = 'Money in'", values: [] },
            { sql: 'UPDATE page SET revision = revision + 1', values: [] },
          ]);
        }
        return rows;
      },
    };

    expect((await buildModel(reader)).groups[0]?.name).toBe('Money in');
  });
}
