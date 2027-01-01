import type { IContentWriteContext } from '../interfaces/i-content-write-context.js';
import type { ISiteComponent } from '../interfaces/i-site-component.js';
import type { ISiteGroup } from '../interfaces/i-site-group.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusReader } from '../ports/status-reader.port.js';

/** What readers see of a group or a component, as the database has it. */
interface IPresentRow {
  id: string;
  updatedAt: number;
  /** The fields that people set, as JSON: the same text as {@link describeGroup} or {@link describeComponent} gives. */
  fieldsJson: string;
}

/** What is to be taken back. */
interface IWantedComponents {
  pageId: string;
  /** The public model. */
  model: ISiteModel;
  /** Whether the page wins also over what was changed in the database later. */
  isPageRight: boolean;
}

/**
 * Plans what brings the groups and components of a restored database up to the public page (F50, design part 3 §16.2).
 *
 * @remarks
 * What is not public stays as it is: the checks of a component and what they may do. A component that an event names and that
 * is in neither has left the page since, so it comes back as an archived one, for the event to have its name.
 *
 * @param context - the content write's reader and time.
 * @param wanted - the page, the public model and which of the two is right.
 * @returns the statements; none when the database lacks nothing.
 */
export async function planComponents(
  { atMs, reader }: IContentWriteContext,
  { isPageRight, model, pageId }: IWantedComponents,
): Promise<IStatusStatement[]> {
  const [groups, components] = await Promise.all([
    readPresent(reader, pageId, groupSql),
    readPresent(reader, pageId, componentSql),
  ]);
  const isLacking = (
    present: IPresentRow | undefined,
    updatedAtMs: number,
    fieldsJson: string,
  ): boolean =>
    present === undefined ||
    updatedAtMs > present.updatedAt ||
    (isPageRight && (updatedAtMs !== present.updatedAt || fieldsJson !== present.fieldsJson));
  const knownIds = new Set([...model.components.map(({ id }) => id), ...components.keys()]);
  const gone = [...listNamedComponents(model)].filter(([id]) => !knownIds.has(id));
  return [
    ...model.groups
      .filter((group) => isLacking(groups.get(group.id), group.updatedAtMs, describeGroup(group)))
      .map((group) => toGroupUpsert(pageId, group)),
    ...model.components
      .filter((one) => isLacking(components.get(one.id), one.updatedAtMs, describeComponent(one)))
      .map((component) => toComponentUpsert(pageId, component)),
    ...gone.map(([id, name]) => ({
      sql: `INSERT INTO component (id, pageId, name, position, createdAt, updatedAt, archivedAt)
  VALUES (?1, ?2, ?3, 0, ?4, ?4, ?4)`,
      values: [id, pageId, name, atMs],
    })),
  ];
}

/**
 * Finds the components that were changed after the backup and whose uptime the page does not show, so that nobody can tell what they
 * showed since.
 *
 * @param reader - reads the database, before the components are taken back.
 * @param wanted - the page, the public model and which of the two is right.
 * @returns their ids.
 */
export async function listUntoldComponents(
  reader: IStatusReader,
  { isPageRight, model, pageId }: IWantedComponents,
): Promise<string[]> {
  const presents = await readPresent(reader, pageId, componentSql);
  return model.components
    .filter(({ id, updatedAtMs, uptime }) => {
      const updatedAt = presents.get(id)?.updatedAt ?? -Infinity;
      const isChanged = isPageRight ? updatedAtMs !== updatedAt : updatedAtMs > updatedAt;
      return uptime === null && isChanged;
    })
    .map(({ id }) => id);
}

const groupSql = `SELECT id, updatedAt, json_array(name, description, position) AS fieldsJson
  FROM componentGroup WHERE pageId = ?1`;

const componentSql = `SELECT id, updatedAt, json_array(groupId, name, description, position, ownStatus, isUptimeShown,
    isShownOnlyWhenDegraded, archivedAt) AS fieldsJson
  FROM component WHERE pageId = ?1`;

function describeGroup({ description, name, position }: ISiteGroup): string {
  return JSON.stringify([name, description, position]);
}

function describeComponent(component: ISiteComponent): string {
  const { description, groupId, isShownOnlyWhenDegraded, name, ownStatus, position, uptime } =
    component;
  const switches = [Number(uptime !== null), Number(isShownOnlyWhenDegraded)];
  return JSON.stringify([groupId, name, description, position, ownStatus, ...switches, null]);
}

/** Reads what the database has, archived ones included, by the ids. */
async function readPresent(
  reader: IStatusReader,
  pageId: string,
  sql: string,
): Promise<ReadonlyMap<string, IPresentRow>> {
  const rows = await reader.readAll<IPresentRow>({ sql, values: [pageId] });
  return new Map(rows.map((row) => [row.id, row]));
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
