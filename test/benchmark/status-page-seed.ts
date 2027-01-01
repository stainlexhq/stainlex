import { DatabaseSync } from 'node:sqlite';

import { seededPageId } from '../e2e/f50-page-seed.ts';

const dayMs = 86_400_000;

/** How much there is on a page and behind it. */
export interface ILoadSize {
  readonly components: number;
  readonly linkedPages: number;
  /** Who gets every update. */
  readonly people: number;
  /** Who chose three components, beside them. */
  readonly choosers: number;
  /** Past incidents, spread evenly over {@link years}, each with four updates. */
  readonly incidents: number;
  readonly years: number;
  /** Updates of the last month that went to everybody: a delivery is kept for 30 days. */
  readonly toldUpdates: number;
}

/** The page of design part 3 §18: Statuspage's own largest plan, five years old, with the 40 updates a month of its estimate. */
export const fullLoad: ILoadSize = {
  ...{ components: 1_100, linkedPages: 100, people: 25_000, choosers: 2_500 },
  ...{ incidents: 1_000, years: 5, toldUpdates: 40 },
};

/** @returns the host of a listed status page, by its number from 1 on. */
export function toLinkedHost(number: number): string {
  return `status-${String(number)}.example.com`;
}

/** SQL for a table `number` with the numbers from 1 to `?1`. Node gives SQLite every number as a real one, so a text needs a `CAST`. */
const numbersSql =
  'WITH RECURSIVE number(value) AS (SELECT 1 UNION ALL SELECT value + 1 FROM number WHERE value < ?1)';

/** @returns SQL for an id as the product makes them, of twelve letters and digits: it goes by that when it reads the name of a public file. */
function toIdSql(start: string, numberSql = 'value'): string {
  return `printf('${start}%08d', ${numberSql})`;
}

/** Fills what readers see: components in groups with their history, incidents of years, and other status pages. */
function addContent(database: DatabaseSync, size: ILoadSize, nowMs: number): void {
  const firstMs = nowMs - size.years * 365 * dayMs;
  const spacingMs = Math.floor((nowMs - firstMs) / (size.incidents + 1));
  const run = (sql: string, ...values: ReadonlyArray<string | number>): void => {
    database.prepare(sql).run(...values);
  };
  run(
    `${numbersSql} INSERT INTO componentGroup (id, pageId, name, position, createdAt, updatedAt)
      SELECT ${toIdSql('grou')}, ?2, 'Region ' || value, 100 + value, ?3, ?3 FROM number`,
    ...[Math.ceil(size.components / 30), seededPageId, firstMs],
  );
  run(
    `${numbersSql} INSERT INTO component (id, pageId, groupId, name, description, position, createdAt, updatedAt)
      SELECT ${toIdSql('part')}, ?2, ${toIdSql('grou', '(value - 1) / 30 + 1')}, 'Service ' || value || ' of the platform',
        'What service ' || value || ' does for customers', 100 + value, ?3, ?3 FROM number`,
    ...[size.components, seededPageId, firstMs],
  );
  run(
    `${numbersSql} INSERT INTO incident (id, pageId, kind, state, name, impact, origin, startedAt, createdAt, updatedAt, publishedAt, resolvedAt)
      SELECT ${toIdSql('past')}, ?2, 'incident', 'resolved', 'Service ' || value || ' answers slowly', 'major', 'person',
        ?3 + value * ?4, ?3 + value * ?4, ?3 + value * ?4 + 3600000, ?3 + value * ?4, ?3 + value * ?4 + 3600000 FROM number`,
    ...[size.incidents, seededPageId, firstMs, spacingMs],
  );
  database.exec(`INSERT INTO incidentUpdate (id, incidentId, state, body, displayAt, createdAt, isTold, componentsJson)
    SELECT substr(state.value, 1, 4) || substr(incident.id, 5), incident.id, state.value, state.body, startedAt + state.afterMs, startedAt + state.afterMs, 1, '[]'
    FROM incident, (
      SELECT 'investigating' AS value, 0 AS afterMs, 'Some requests take longer than usual. We are looking for the cause, and write again within 30 minutes.' AS body
      UNION ALL SELECT 'identified', 900000, 'A database has too many connections. We are moving some of them to another one.'
      UNION ALL SELECT 'monitoring', 2700000, 'Requests are as fast as before. We go on watching.'
      UNION ALL SELECT 'resolved', 3600000, 'It is over. Between the first and the last message about four in a hundred requests were slow.') AS state
    WHERE incident.id LIKE 'past%'`);
  database.exec(`INSERT INTO incidentComponent (incidentId, componentId, status)
    SELECT incident.id, component.id, 'partial_outage' FROM incident JOIN component ON component.id = 'part' || substr(incident.id, 5)
    WHERE incident.id LIKE 'past%'`);
  // Each component was well, then perhaps had its incident, and has been well since.
  database.exec(`INSERT INTO componentStatusSpan (id, componentId, status, startedAt, endedAt)
    SELECT 'before' || component.id, component.id, 'operational', component.createdAt, startedAt
      FROM component LEFT JOIN incident ON incident.id = 'past' || substr(component.id, 5) WHERE component.id LIKE 'part%'
    UNION ALL SELECT 'during' || component.id, component.id, 'partial_outage', startedAt, resolvedAt
      FROM component JOIN incident ON incident.id = 'past' || substr(component.id, 5) WHERE component.id LIKE 'part%'
    UNION ALL SELECT 'after' || component.id, component.id, 'operational', resolvedAt, NULL
      FROM component JOIN incident ON incident.id = 'past' || substr(component.id, 5) WHERE component.id LIKE 'part%'`);
  run(
    `${numbersSql} INSERT INTO linkedPage (id, pageId, name, url, groupName, position, createdAt, updatedAt)
      SELECT ${toIdSql('link')}, ?2, 'Supplier ' || value, 'https://status-' || value || '.example.com',
        'Suppliers ' || ((value - 1) / 10 + 1), value, ?3, ?3 FROM number`,
    ...[size.linkedPages, seededPageId, firstMs],
  );
}

/** Signs people up, and writes down what they got in the last month. */
function addPeople(database: DatabaseSync, size: ILoadSize, nowMs: number): void {
  database
    .prepare(
      `${numbersSql} INSERT INTO subscriber (id, pageId, channel, address, addressHash, state, isWholePage, linkToken, createdAt, confirmedAt, consentJson)
        SELECT 'p' || value, ?2, 'email', 'markedprivate-p' || value || '@example.com', 'hash' || value, 'active', value <= ?4,
          'MarkedPrivateToken' || value, ?3, ?3, '{"at":0,"text":"Send me status updates.","source":"The form"}' FROM number`,
    )
    .run(size.people + size.choosers, seededPageId, nowMs - 400 * dayMs, size.people);
  database
    .prepare(
      `INSERT INTO subscriberComponent (subscriberId, componentId)
        SELECT subscriber.id, ${toIdSql('part', '(CAST(substr(subscriber.id, 2) AS INTEGER) * 7 + step.value) % CAST(?1 AS INTEGER) + 1')}
        FROM subscriber, (SELECT 0 AS value UNION ALL SELECT 1 UNION ALL SELECT 2) AS step WHERE isWholePage = 0`,
    )
    .run(size.components);
  database
    .prepare(
      `${numbersSql} INSERT INTO notice (id, pageId, subjectKind, subjectId, kind, occasion, isByPerson, detailJson, createdAt, fannedOutAt, finishedAt, countsJson)
        SELECT 'told' || value, ?2, 'incident', ${toIdSql('past', 'CAST(?3 AS INTEGER) - (value - 1) / 4')}, 'update', 'told' || value, 1,
          '{"revision":0,"componentIds":[]}', ?4 - value * 57600000, ?4 - value * 57600000, ?4 - value * 57600000 + 3000000,
          '{"sent":' || CAST(?5 AS INTEGER) || '}' FROM number`,
    )
    .run(size.toldUpdates, seededPageId, size.incidents, nowMs, size.people);
  database.exec(`INSERT INTO delivery (noticeId, subscriberId, state, attempts, dueAt)
    SELECT notice.id, subscriber.id, 'sent', 1, notice.createdAt FROM notice, subscriber WHERE notice.id LIKE 'told%' AND isWholePage = 1`);
}

/**
 * Makes the page of a test as large as one of {@link ILoadSize} (F50, task 1810).
 *
 * @param databasePath - its database, whose server is not started yet.
 * @param size - how much there is.
 */
export function seedLoad(databasePath: string, size: ILoadSize): void {
  const database = new DatabaseSync(databasePath);
  try {
    database.exec('BEGIN');
    const nowMs = Date.now();
    addContent(database, size, nowMs);
    addPeople(database, size, nowMs);
    database.exec('COMMIT');
  } finally {
    database.close();
  }
}
