import { ImportedRowKind } from '../enums/imported-row-kind.enum.js';
import type { IComponentImportRow, IGroupImportRow } from '../interfaces/i-component-import-row.js';
import type { IImportedComponent, ImportedGroup } from '../interfaces/i-imported-component.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusReader } from '../ports/status-reader.port.js';

/** The columns of a row that one screen changes, and that an import refreshes together. */
export interface IImportPart<TRow> {
  kind: ImportedRowKind;
  columns: ReadonlyArray<keyof TRow & string>;
}

/** What an import brings of groups. */
export const groupParts: ReadonlyArray<IImportPart<IGroupImportRow>> = [
  { kind: ImportedRowKind.componentGroup, columns: ['name', 'description'] },
  { kind: ImportedRowKind.componentGroupPlace, columns: ['position'] },
];

/** What an import brings of components, but for their status, which has a record too. */
export const componentParts: ReadonlyArray<IImportPart<IComponentImportRow>> = [
  {
    kind: ImportedRowKind.component,
    columns: ['name', 'description', 'startDate', 'isUptimeShown', 'isShownOnlyWhenDegraded'],
  },
  { kind: ImportedRowKind.componentPlace, columns: ['groupId', 'position'] },
];

/** The status of a component. */
export const componentStatusPart: IImportPart<IComponentImportRow> = {
  kind: ImportedRowKind.componentStatus,
  columns: ['ownStatus'],
};

/** The columns of each table. */
const groupColumns = [
  ...(['id', 'name', 'description', 'position', 'createdAt', 'updatedAt'] as const),
];
const componentColumns = [
  ...([...groupColumns, 'groupId', 'startDate', 'ownStatus'] as const),
  ...(['isUptimeShown', 'isShownOnlyWhenDegraded'] as const),
];

/** @returns the content of a part, for the rule to compare. */
export function toPartText<TRow>(row: TRow, { columns }: IImportPart<TRow>): string {
  return JSON.stringify(columns.map((column) => row[column]));
}

/**
 * Reads groups as they are here.
 *
 * @param reader - the write's reader.
 * @param ids - their ids.
 * @returns those that are here, by their ids.
 */
export function readPresentGroups(
  reader: IStatusReader,
  ids: readonly string[],
): Promise<ReadonlyMap<string, IGroupImportRow>> {
  return readPresent<IGroupImportRow>(reader, ids, {
    sql: `SELECT ${groupColumns.join(', ')} FROM componentGroup WHERE id IN (SELECT value FROM json_each(?1))`,
  });
}

/** As {@link readPresentGroups}, for components. One that has left the page is not here. */
export function readPresentComponents(
  reader: IStatusReader,
  ids: readonly string[],
): Promise<ReadonlyMap<string, IComponentImportRow>> {
  return readPresent<IComponentImportRow>(reader, ids, {
    sql: `SELECT ${componentColumns.join(', ')} FROM component
  WHERE id IN (SELECT value FROM json_each(?1)) AND archivedAt IS NULL`,
  });
}

/** @returns a group as the database is to have it. With the present one, an empty text of the old page clears none that is here. */
export function toGroupRow(
  { createdAtMs, description, id, name, position, updatedAtMs }: ImportedGroup,
  present?: IGroupImportRow,
): IGroupImportRow {
  const written = description?.trim() ?? '';
  return {
    ...{ id, name, position, createdAt: createdAtMs, updatedAt: updatedAtMs },
    description: written === '' ? (present?.description ?? null) : written,
  };
}

/** @returns a component as {@link toGroupRow} a group. Without its group it stands by itself. */
export function toComponentRow(
  component: IImportedComponent,
  groupIds: ReadonlySet<string>,
  present?: IComponentImportRow,
): IComponentImportRow {
  const { groupId, isShownOnlyWhenDegraded, isUptimeShown, ownStatus, startDate } = component;
  return {
    ...toGroupRow(component, present),
    groupId: groupId !== null && groupIds.has(groupId) ? groupId : null,
    ...{ startDate, ownStatus, isUptimeShown: Number(isUptimeShown) },
    isShownOnlyWhenDegraded: Number(isShownOnlyWhenDegraded),
  };
}

/** @returns the statements that add groups. */
export function toGroupsInsert(
  pageId: string,
  rows: readonly IGroupImportRow[],
): IStatusStatement[] {
  return toInsert('componentGroup', groupColumns, pageId, rows);
}

/** @returns the statements that add components. */
export function toComponentsInsert(
  pageId: string,
  rows: readonly IComponentImportRow[],
): IStatusStatement[] {
  return toInsert('component', componentColumns, pageId, rows);
}

/** @returns the statement that refreshes one part of rows that are here, whatever else the page knows of them left alone. */
export function toPartUpdate<TRow extends IGroupImportRow>(
  table: 'component' | 'componentGroup',
  { columns }: Pick<IImportPart<TRow>, 'columns'>,
  rows: readonly TRow[],
): IStatusStatement[] {
  if (rows.length === 0) return [];
  const values = columns.map((column) => `${column} = part.value ->> '${column}'`).join(', ');
  return [
    {
      sql: `UPDATE ${table} SET ${values}, updatedAt = MAX(updatedAt, part.value ->> 'updatedAt')
  FROM json_each(?1) AS part WHERE ${table}.id = part.value ->> 'id'`,
      values: [JSON.stringify(rows)],
    },
  ];
}

async function readPresent<TRow extends IGroupImportRow>(
  reader: IStatusReader,
  ids: readonly string[],
  { sql }: Pick<IStatusStatement, 'sql'>,
): Promise<ReadonlyMap<string, TRow>> {
  const rows = await reader.readAll<TRow>({ sql, values: [JSON.stringify(ids)] });
  return new Map(rows.map((row) => [row.id, row]));
}

/** @returns a statement for each row: with several rows in one, SQLite plans to look through all that names a component. */
function toInsert<TRow extends IGroupImportRow>(
  table: 'component' | 'componentGroup',
  columns: ReadonlyArray<keyof TRow & string>,
  pageId: string,
  rows: readonly TRow[],
): IStatusStatement[] {
  const places = columns.map((_column, place) => `?${String(place + 2)}`);
  return rows.map((row) => ({
    sql: `INSERT INTO ${table} (pageId, ${columns.join(', ')}) VALUES (?1, ${places.join(', ')})`,
    values: [pageId, ...columns.map((column) => row[column] as string | number | null)],
  }));
}
