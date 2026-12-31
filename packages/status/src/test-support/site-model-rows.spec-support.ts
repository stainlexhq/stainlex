import { expect, it } from 'vitest';

import { ComponentStatus } from '../enums/component-status.enum.js';
import type { ISiteRows } from '../interfaces/i-site-rows.js';
import type { IUptimeSpan } from '../interfaces/i-uptime-span.js';
import type { IUptimeStoredDay } from '../interfaces/i-uptime-stored-day.js';
import type { IStatusDatabase } from '../ports/status-database.port.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { LocalTimeService } from '../services/local-time.service.js';
import { SiteRowsService } from '../services/site-rows.service.js';
import { toSiteModelText } from '../services/site-model-text.function.js';
import {
  fillFullDatabase,
  fullDatabasePageId,
  fullDatabaseTimes,
} from './full-database.spec-support.js';
import { UptimeDayService } from '../services/uptime-day.service.js';
import { UptimeService } from '../services/uptime.service.js';
import { dumpDatabase, findPrivateStrings, readTables } from './private-strings.spec-support.js';
import {
  buildModel,
  type ISiteModelDatabases,
  listEventIds,
} from './site-model-fixture.spec-support.js';
import { CountingRandom, SettableClock } from './status-store-fixture.spec-support.js';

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

/** The history of one component, made up. */
interface IRandomHistory {
  id: string;
  startDate: string | null;
  spans: readonly IUptimeSpan[];
  storedDays: readonly IUptimeStoredDay[];
}

/** @returns a component with gaps in its record, and in its stored days, of which most have no downtime. */
function makeHistory(id: string, dates: readonly string[], random: CountingRandom): IRandomHistory {
  const roll = (count: number): number => Math.floor(random.nextFloat() * count);
  const storedShare = random.nextFloat();
  const statuses = Object.values(ComponentStatus);
  const spans = dates.flatMap((date, place) => {
    if (roll(8) === 0) return [];
    const startedAt = Date.parse(date) + roll(6) * 3_600_000;
    const isLast = place === dates.length - 1;
    const status = roll(3) === 0 ? statuses[roll(statuses.length)] : undefined;
    return [
      {
        status: status ?? ComponentStatus.operational,
        ...{ startedAt, endedAt: isLast ? null : startedAt + (1 + roll(18)) * 3_600_000 },
      },
    ];
  });
  const storedDays = dates.slice(0, -1).flatMap((day) => {
    if (random.nextFloat() > storedShare) return [];
    const isDown = roll(6) === 0;
    return [{ day, majorSeconds: isDown ? roll(3) * 60 : 0, partialSeconds: isDown ? 47 : 0 }];
  });
  return { id, startDate: roll(3) === 0 ? (dates[roll(60)] ?? null) : null, spans, storedDays };
}

/** @returns 400 components, the same ones in every run. */
function makeHistories(dates: readonly string[]): IRandomHistory[] {
  const random = new CountingRandom(17);
  return Array.from({ length: 400 }, (_value, place) =>
    makeHistory(`random${String(place).padStart(6, '0')}`, dates, random),
  );
}

/** @returns the imported days as the public model gets them. */
async function readImportedDays(
  reader: IStatusReader,
  dates: readonly string[],
): Promise<ISiteRows['importedDays']> {
  const window = { firstDay: dates[0] ?? '', lastDay: dates.at(-1) ?? '', startMs: 0 };
  const rows = await new SiteRowsService(reader).readRows(fullDatabasePageId, window);
  return rows?.importedDays ?? [];
}

/** Puts the components and their stored days into a database. */
async function insertHistories(
  database: IStatusDatabase,
  histories: readonly IRandomHistory[],
): Promise<void> {
  await database.writeBatch([
    {
      sql: `INSERT INTO component (id, pageId, name, position, createdAt, updatedAt)
  SELECT value ->> 'id', ?1, 'Random', 1, 0, 0 FROM json_each(?2)`,
      values: [fullDatabasePageId, JSON.stringify(histories.map(({ id }) => ({ id })))],
    },
    {
      sql: `INSERT INTO componentDay (componentId, day, majorSeconds, partialSeconds)
  SELECT one.value ->> 'id', day.value ->> 'day', day.value ->> 'majorSeconds', day.value ->> 'partialSeconds'
  FROM json_each(?1) AS one, json_each(one.value, '$.storedDays') AS day`,
      values: [JSON.stringify(histories)],
    },
  ]);
}

/** How the imported days are read. */
export function defineImportedDayTests({ openFull }: ISiteModelDatabases): void {
  it('reads imported days in runs that give the same days and months as each day by itself', async () => {
    const database = await openFull();
    // The clocks change on 25 October, within the 90 days.
    const days = new LocalTimeService(new SettableClock()).cutLatestDays(
      ...([90, Date.parse('2026-12-29T14:00:00Z'), 'Europe/London'] as const),
    );
    const dates = days.map(({ date }) => date);
    const histories = makeHistories(dates);
    await insertHistories(database, histories);

    const readDays = await readImportedDays(database, dates);
    const runs = Map.groupBy(readDays, ({ componentId }) => componentId);
    const uptimes = new UptimeService();
    for (const { id, ...history } of histories) {
      const joinedHistory = { ...history, storedDays: runs.get(id) ?? [] };
      const [single = [], joined = []] = [history, joinedHistory].map((one) =>
        new UptimeDayService().workOutDays(one, days),
      );
      expect(joined, id).toEqual(single);
      expect(uptimes.workOutMonths(joined), id).toEqual(uptimes.workOutMonths(single));
    }
    const dayCount = histories.reduce((sum, { storedDays }) => sum + storedDays.length, 0);
    expect(readDays.length).toBeLessThan(dayCount * 0.75);
  });

  it('reads 90 days without downtime as one row', async () => {
    const database = await openFull();
    await database.writeBatch([
      { sql: 'DELETE FROM componentDay', values: [] },
      {
        sql: `INSERT INTO componentDay (componentId, day, majorSeconds, partialSeconds)
  SELECT 'webhooks0001', date('2026-10-02', '+' || value || ' days'), 0, 0 FROM json_each(?1)`,
        values: [JSON.stringify(Array.from({ length: 88 }, (_value, place) => place))],
      },
    ]);

    const { components } = await buildModel(database);

    const own = components.find(({ id }) => id === 'webhooks0001');
    expect(own?.uptime?.importedDays).toEqual([
      { day: '2026-10-02', dayCount: 88, majorSeconds: 0, partialSeconds: 0 },
    ]);
  });
}
