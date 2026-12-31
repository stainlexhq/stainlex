import type { IImportedEventRecord } from '../interfaces/i-imported-event-record.js';
import type { ISitePostmortem } from '../interfaces/i-site-postmortem.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import {
  eventColumns,
  toComponentRows,
  toEventRow,
  toUpdateRows,
  updateColumns,
} from './event-import-statements.function.js';

/** A row of the database, by its columns. */
type DatabaseRow = Readonly<Record<string, string | number | null>>;

/** A row of the table `incident`. */
interface IPresentEventRow extends DatabaseRow {
  id: string;
}

/** A postmortem that readers see here. */
interface IPresentPostmortemRow extends ISitePostmortem {
  /** The id of its incident. */
  id: string;
}

/** The rows of one incident or downtime. */
interface IEventRows {
  event: object;
  updates: readonly object[];
  components: readonly object[];
}

/**
 * The columns that say something of it. When it was changed last and what the team was told of it move by themselves, and nobody
 * is told of what an import brings.
 */
const comparedColumns = eventColumns.filter(
  (column) => !['updatedAt', 'teamRemindersJson'].includes(column),
);
const comparedUpdateColumns = updateColumns.filter(
  (column) => !['isTellingWanted', 'isTold'].includes(column),
);
const comparedComponentColumns = ['incidentId', 'componentId', 'status'];

/** @returns the content of an imported incident or downtime as the database is to have it, for the rule to compare. */
export function toEventText(record: IImportedEventRecord): string {
  return toText({
    event: toEventRow(record),
    updates: toUpdateRows(record),
    components: toComponentRows(record),
  });
}

/**
 * Reads incidents and downtime as they are here.
 *
 * @param reader - the write's reader.
 * @param ids - their ids.
 * @returns the content of each that is here, by its id, as {@link toEventText} gives it.
 */
export async function readPresentEvents(
  reader: IStatusReader,
  ids: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const values = [JSON.stringify(ids)];
  const listed = 'IN (SELECT value FROM json_each(?1))';
  const [events, updates, components] = await Promise.all([
    reader.readAll<IPresentEventRow>({
      sql: `SELECT ${comparedColumns.join(', ')} FROM incident WHERE id ${listed}`,
      values,
    }),
    reader.readAll<DatabaseRow>({
      sql: `SELECT ${comparedUpdateColumns.join(', ')} FROM incidentUpdate WHERE incidentId ${listed}`,
      values,
    }),
    reader.readAll<DatabaseRow>({
      sql: `SELECT ${comparedComponentColumns.join(', ')} FROM incidentComponent WHERE incidentId ${listed}`,
      values,
    }),
  ]);
  const updatesById = Map.groupBy(updates, ({ incidentId }) => incidentId);
  const componentsById = Map.groupBy(components, ({ incidentId }) => incidentId);
  return new Map(
    events.map((event) => {
      const { id } = event;
      const rows = { updates: updatesById.get(id) ?? [], components: componentsById.get(id) ?? [] };
      return [id, toText({ event, ...rows })];
    }),
  );
}

/**
 * Reads the postmortems that are here.
 *
 * @param reader - the write's reader.
 * @param ids - the ids of the incidents.
 * @returns those that readers see, by the ids of their incidents.
 */
export async function readPresentPostmortems(
  reader: IStatusReader,
  ids: readonly string[],
): Promise<ReadonlyMap<string, ISitePostmortem>> {
  if (ids.length === 0) return new Map();
  const rows = await reader.readAll<IPresentPostmortemRow>({
    sql: `SELECT id, postmortemText AS text, postmortemPublishedAt AS publishedAtMs FROM incident
  WHERE id IN (SELECT value FROM json_each(?1)) AND postmortemText IS NOT NULL AND postmortemPublishedAt IS NOT NULL`,
    values: [JSON.stringify(ids)],
  });
  return new Map(rows.map(({ id, publishedAtMs, text }) => [id, { text, publishedAtMs }]));
}

/** @returns the rows as one text, which is the same whatever order they come in. */
function toText({ components, event, updates }: IEventRows): string {
  return JSON.stringify([
    toRowText(event, comparedColumns),
    updates.map((update) => toRowText(update, comparedUpdateColumns)).toSorted(),
    components.map((component) => toRowText(component, comparedComponentColumns)).toSorted(),
  ]);
}

/** @returns the columns of a row as the database gives them back, which has numbers for yes and no. */
function toRowText(row: object, columns: readonly string[]): string {
  const values = new Map<string, unknown>(Object.entries(row));
  return JSON.stringify(
    columns.map((column) => {
      const value = values.get(column) ?? null;
      return typeof value === 'boolean' ? Number(value) : value;
    }),
  );
}
