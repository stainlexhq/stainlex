import type { IContentWriteContext } from '../interfaces/i-content-write-context.js';
import type { ISiteComponent } from '../interfaces/i-site-component.js';
import type { ISiteGroup } from '../interfaces/i-site-group.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusReader } from '../ports/status-reader.port.js';

/** When a group or a component was changed last. */
interface IUpdatedAtRow {
  id: string;
  updatedAt: number;
}

/**
 * Plans what brings the groups and components of a restored database up to the public page (F50, design part 3 §16.2).
 *
 * @remarks
 * What is not public stays as it is: the checks of a component and what they may do. A component that an event names and that
 * is in neither has left the page since, so it comes back as an archived one, for the event to have its name.
 *
 * @param context - the content write's reader and time.
 * @param pageId - the page.
 * @param model - the public model.
 * @returns the statements; none when the database lacks nothing.
 */
export async function planComponents(
  { atMs, reader }: IContentWriteContext,
  pageId: string,
  model: ISiteModel,
): Promise<IStatusStatement[]> {
  const [groupTimes, componentTimes] = await Promise.all([
    readTimes(reader, 'componentGroup', pageId),
    readTimes(reader, 'component', pageId),
  ]);
  const knownIds = new Set([...model.components.map(({ id }) => id), ...componentTimes.keys()]);
  const gone = [...listNamedComponents(model)].filter(([id]) => !knownIds.has(id));
  return [
    ...model.groups
      .filter(({ id, updatedAtMs }) => updatedAtMs > (groupTimes.get(id) ?? -Infinity))
      .map((group) => toGroupUpsert(pageId, group)),
    ...model.components
      .filter(({ id, updatedAtMs }) => updatedAtMs > (componentTimes.get(id) ?? -Infinity))
      .map((component) => toComponentUpsert(pageId, component)),
    ...gone.map(([id, name]) => ({
      sql: `INSERT INTO component (id, pageId, name, position, createdAt, updatedAt, archivedAt)
  VALUES (?1, ?2, ?3, 0, ?4, ?4, ?4)`,
      values: [id, pageId, name, atMs],
    })),
  ];
}

/** Reads when each group or component was changed last, archived ones included. */
async function readTimes(
  reader: IStatusReader,
  table: 'component' | 'componentGroup',
  pageId: string,
): Promise<ReadonlyMap<string, number>> {
  const rows = await reader.readAll<IUpdatedAtRow>({
    sql: `SELECT id, updatedAt FROM ${table} WHERE pageId = ?1`,
    values: [pageId],
  });
  return new Map(rows.map(({ id, updatedAt }) => [id, updatedAt]));
}

/** @returns the name of every component that an event speaks of, by its id. */
function listNamedComponents({ events }: ISiteModel): ReadonlyMap<string, string> {
  const named = events.flatMap(({ components, updates }) => [
    ...components,
    ...updates.flatMap((update) => update.components),
  ]);
  return new Map(named.map(({ componentId, name }) => [componentId, name]));
}

function toGroupUpsert(pageId: string, group: ISiteGroup): IStatusStatement {
  return {
    sql: `INSERT INTO componentGroup (id, pageId, name, description, position, createdAt, updatedAt)
  VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
  ON CONFLICT (id) DO UPDATE SET name = excluded.name, description = excluded.description, position = excluded.position,
    updatedAt = excluded.updatedAt`,
    values: [
      ...[group.id, pageId, group.name, group.description, group.position],
      ...[group.createdAtMs, group.updatedAtMs],
    ],
  };
}

/** The start date of a component that is there stays, since its record would have to be worked out again. */
function toComponentUpsert(pageId: string, component: ISiteComponent): IStatusStatement {
  return {
    sql: `INSERT INTO component (id, pageId, groupId, name, description, position, startDate, createdAt, updatedAt, ownStatus,
    isUptimeShown, isShownOnlyWhenDegraded)
  VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
  ON CONFLICT (id) DO UPDATE SET groupId = excluded.groupId, name = excluded.name, description = excluded.description,
    position = excluded.position, updatedAt = excluded.updatedAt, ownStatus = excluded.ownStatus,
    isUptimeShown = excluded.isUptimeShown, isShownOnlyWhenDegraded = excluded.isShownOnlyWhenDegraded, archivedAt = NULL`,
    values: [
      ...[component.id, pageId, component.groupId, component.name, component.description],
      ...[component.position, component.startDate, component.createdAtMs, component.updatedAtMs],
      ...[component.ownStatus, Number(component.uptime !== null)],
      Number(component.isShownOnlyWhenDegraded),
    ],
  };
}
