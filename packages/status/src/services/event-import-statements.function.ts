import type { IImportedEventRecord } from '../interfaces/i-imported-event-record.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';

/**
 * The longest text of one list, in characters. D1 takes at most 2 MB in a value, and a character has up to three bytes
 * (https://developers.cloudflare.com/d1/platform/limits/).
 */
const maximumListLength = 500_000;

/** The columns of `incident` that an import fills, but for its page. Each has the name of its key in the list. */
export const eventColumns = [
  ...['id', 'kind', 'state', 'name', 'impact', 'impactOverride', 'origin', 'isAutomatic'],
  ...['isBackfilled', 'startedAt', 'createdAt', 'updatedAt', 'publishedAt', 'monitoringAt'],
  ...['resolvedAt', 'scheduledFor', 'scheduledUntil', 'stepsJson', 'postmortemText'],
  ...['postmortemPublishedAt', 'metadataJson', 'teamRemindersJson'],
];

/** The columns of `incidentUpdate`, in the same way. */
export const updateColumns = [
  ...['id', 'incidentId', 'state', 'body', 'displayAt', 'createdAt', 'editedAt', 'isPublic'],
  ...['isTellingWanted', 'isTold', 'componentsJson'],
];

/**
 * Makes the statements that write imported incidents and downtimes, but for what their components showed. What was there of the
 * same ones before gives way.
 *
 * @param pageId - the page.
 * @param records - the incidents and downtimes.
 * @returns the statements, whose lists are short enough for D1 however long the texts are.
 */
export function toEventStatements(
  pageId: string,
  records: readonly IImportedEventRecord[],
): IStatusStatement[] {
  const idsJson = JSON.stringify(records.map(({ event }) => event.id));
  const components = records.flatMap(toComponentRows);
  return [
    ...toJsonLists(records.map(toEventRow)).map((listJson) => ({
      sql: `INSERT INTO incident (pageId, ${eventColumns.join(', ')})
  SELECT ?1, ${toValues(eventColumns)} FROM json_each(?2) WHERE TRUE
  ON CONFLICT (id) DO UPDATE SET ${eventColumns
    .filter((column) => column !== 'id')
    .map((column) => `${column} = excluded.${column}`)
    .join(', ')}`,
      values: [pageId, listJson],
    })),
    ...['incidentUpdate', 'incidentComponent'].map((table) => ({
      sql: `DELETE FROM ${table} WHERE incidentId IN (SELECT value FROM json_each(?1))`,
      values: [idsJson],
    })),
    // Of two updates with one time the one that was written later is the newer one, so their order counts.
    ...toJsonLists(records.flatMap(toUpdateRows)).map((listJson) => ({
      sql: `INSERT INTO incidentUpdate (${updateColumns.join(', ')})
  SELECT ${toValues(updateColumns)} FROM json_each(?1) ORDER BY key`,
      values: [listJson],
    })),
    ...toJsonLists(components).map((listJson) => ({
      sql: `INSERT INTO incidentComponent (incidentId, componentId, status)
  SELECT value ->> 'incidentId', value ->> 'componentId', value ->> 'status' FROM json_each(?1) ORDER BY key`,
      values: [listJson],
    })),
  ];
}

/**
 * Makes the statements that put what incidents and downtimes claimed in place of what was on record for them.
 *
 * @param records - the incidents and downtimes.
 * @returns the statements.
 */
export function toClaimStatements(records: readonly IImportedEventRecord[]): IStatusStatement[] {
  const claims = records.flatMap((record) =>
    record.claims.map((claim) => ({ ...claim, claimedBy: record.event.id })),
  );
  return [
    {
      sql: 'DELETE FROM componentClaim WHERE claimedBy IN (SELECT value FROM json_each(?1))',
      values: [JSON.stringify(records.map(({ event }) => event.id))],
    },
    ...toJsonLists(claims).map((listJson) => ({
      sql: `INSERT INTO componentClaim (componentId, claimedBy, status, startedAt, endedAt, isImported)
  SELECT value ->> 'componentId', value ->> 'claimedBy', value ->> 'status', value ->> 'startedAt', value ->> 'endedAt', 1
  FROM json_each(?1) ORDER BY key`,
      values: [listJson],
    })),
  ];
}

/** @returns the SQL that reads each column from a row of the list. */
function toValues(columns: readonly string[]): string {
  return columns.map((column) => `value ->> '${column}'`).join(', ');
}

/** @returns the row of an incident or a downtime itself. */
export function toEventRow({ event, kind, postmortem, reminders }: IImportedEventRecord): object {
  const { components: _components, steps, updates: _updates, ...columns } = event;
  return {
    ...{ ...columns, kind },
    stepsJson: steps === undefined ? null : JSON.stringify(steps),
    postmortemText: postmortem?.text ?? null,
    postmortemPublishedAt: postmortem?.publishedAtMs ?? null,
    teamRemindersJson: reminders === null ? null : JSON.stringify(reminders),
  };
}

/** @returns the rows of its updates. Whoever was to be told of them was told by the old page. */
export function toUpdateRows({ event }: IImportedEventRecord): object[] {
  return event.updates.map(({ components, ...columns }) => ({
    ...{ ...columns, incidentId: event.id, isTold: true },
    componentsJson: JSON.stringify(components),
  }));
}

/** @returns the rows of what it claims for its components. */
export function toComponentRows({ event }: IImportedEventRecord): object[] {
  return event.components.map(({ id, status }) => ({
    ...{ incidentId: event.id, componentId: id, status },
  }));
}

/** @returns the rows as lists in JSON, none longer than allowed unless a single row is. */
function toJsonLists(rows: readonly object[]): string[] {
  const lists: string[][] = [];
  let length = Infinity;
  for (const row of rows) {
    const rowJson = JSON.stringify(row);
    length += rowJson.length + 1;
    if (length > maximumListLength) {
      lists.push([]);
      length = rowJson.length;
    }
    lists.at(-1)?.push(rowJson);
  }
  return lists.map((list) => `[${list.join(',')}]`);
}
