import { instatusStatuses } from '../constants/instatus-words.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { IInstatusThing } from '../interfaces/i-instatus-reading.js';
import type { InstatusRow } from './instatus-row.service.js';

/** Where a component stands, and what a component of a group does not say of itself. */
interface IComponentPlace {
  groupId: string | null;
  /** Within its group, or on the page. */
  position: number;
  /** What has the times at which it was made and changed: itself, or its group. */
  dated: InstatusRow;
}

/** @returns whether readers see a component or a group: no account has shown how a hidden one is told, so both must say so. */
function isShown(row: InstatusRow, publicIds: ReadonlySet<string>): boolean {
  return publicIds.has(row.id()) && !row.has('archivedAt');
}

/** @returns a component or a group that readers do not see, of which only the name is kept. */
function toHiddenItem(row: InstatusRow): IImportItem<ImportItemKind.hiddenComponent> {
  const id = row.id();
  return {
    ...{ kind: ImportItemKind.hiddenComponent, externalId: id, state: ImportItemState.read },
    document: { id, name: row.name() },
  };
}

/** @returns whether a row is a group. One without components is told by its flag alone. */
function isGroup(row: InstatusRow): boolean {
  return row.flag('isParent') || row.rows('children').length > 0;
}

/** @returns a text; `null` for an empty one. */
function readDescription(row: InstatusRow): string | null {
  const text = row.optionalText('description');
  return text === '' ? null : text;
}

/**
 * @returns the group of a component that stands in the list by itself; `null` without one.
 * @remarks Such a one was not seen: those of a group are in the group (raw 21 §2). One alone names its group in each of these ways.
 */
function readGroupId(row: InstatusRow): string | null {
  if (row.has('groupId')) return row.id('groupId');
  if (!row.has('group')) return null;
  return row.objectOrNull('group')?.id() ?? row.id('group');
}

/** @returns a component as a row of the staging table. */
function toComponentItem(
  row: InstatusRow,
  { dated, groupId, position }: IComponentPlace,
): IImportItem<ImportItemKind.component> {
  const id = row.id();
  return {
    ...{ kind: ImportItemKind.component, externalId: id, state: ImportItemState.read },
    document: {
      ...{ id, name: row.name(), description: readDescription(row), group: false },
      ...{ group_id: groupId, position, status: row.word('status', instatusStatuses) },
      showcase: row.flag('showUptime'),
      // One that is hidden, whenever, does not come over.
      only_show_if_degraded: false,
      // Midnight of UTC on that day.
      start_date: row.timeOrNull('startDate')?.slice(0, 10) ?? null,
      ...{ created_at: dated.time('createdAt'), updated_at: dated.time('updatedAt') },
    },
  };
}

/**
 * @returns a group as a row of the staging table. Its own status is not that of its components (raw 21 §2), so it is not even read.
 */
function toGroupItem(
  row: InstatusRow,
  position: number,
): IImportItem<ImportItemKind.componentGroup> {
  const id = row.id();
  return {
    ...{ kind: ImportItemKind.componentGroup, externalId: id, state: ImportItemState.read },
    document: {
      ...{ id, name: row.name(), description: readDescription(row), position },
      ...{ created_at: row.time('createdAt'), updated_at: row.time('updatedAt') },
    },
  };
}

/**
 * Takes a row of the list of components apart (F50, task 1908).
 *
 * @param row - a component, or a group with its components.
 * @param position - its place on the page. Instatus's own numbers go across groups, and two can be the same.
 * @param publicIds - the ids of those that the public page shows. Any other one stays behind.
 * @returns the component; or the group, then its components.
 */
export function listComponentThings(
  row: InstatusRow,
  position: number,
  publicIds: ReadonlySet<string>,
): IInstatusThing[] {
  const toShown = (one: InstatusRow, toItem: () => IImportItem): IInstatusThing => ({
    row: one,
    toItem: (): IImportItem => (isShown(one, publicIds) ? toItem() : toHiddenItem(one)),
  });
  if (!isGroup(row)) {
    const place = { groupId: readGroupId(row), position, dated: row };
    return [toShown(row, () => toComponentItem(row, place))];
  }
  const children = row
    .rows('children')
    .map((child, place) =>
      toShown(child, () =>
        toComponentItem(child, { groupId: row.id(), position: place + 1, dated: row }),
      ),
    );
  return [toShown(row, () => toGroupItem(row, position)), ...children];
}
