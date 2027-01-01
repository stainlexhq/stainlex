import { instatusStatuses, instatusTemplateStates } from '../constants/instatus-words.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import { InstatusWordUnknownException } from '../exceptions/instatus-word-unknown.exception.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { InstatusListKind } from '../interfaces/i-instatus-list.js';
import type {
  IInstatusPublicThings,
  IInstatusTaking,
  IInstatusThing,
} from '../interfaces/i-instatus-reading.js';
import { listComponentThings } from './instatus-component.function.js';
import {
  isPublished,
  readMessage,
  toIncidentItem,
  toMaintenanceItem,
} from './instatus-event.function.js';
import type { InstatusRow } from './instatus-row.service.js';

/** Takes a row apart into the things in it. The number is its place in the list, from 1. */
type ListThings = (
  row: InstatusRow,
  position: number,
  shown: IInstatusPublicThings,
) => IInstatusThing[];

/**
 * @returns an outage as a row of the staging table, under the id of its component first, so that those of one stand together.
 * @remarks
 * One of a kind that nobody knows is not left behind like other things: nobody could say then what the uptime is.
 */
function toOutageItem(row: InstatusRow): IImportItem | null {
  if (!isPublished(row)) return null;
  const component = row.objectOrNull('component') ?? row.refuse('component');
  const componentId = component.id();
  return {
    ...{ kind: ImportItemKind.outage, externalId: `${componentId}/${row.id()}` },
    state: ImportItemState.read,
    document: {
      ...{ componentId, incidentId: row.objectOrNull('incident')?.id() ?? null },
      status: instatusStatuses.get(row.text('status')) ?? row.refuse('status'),
      ...{ startedAt: row.time('from'), endedAt: row.timeOrNull('to') },
    },
  };
}

/** @returns a template as a row of the staging table. Its name is the title of what is made with it; it has no other. */
function toTemplateItem(row: InstatusRow): IImportItem {
  const [id, name] = [row.id(), row.name()];
  return {
    ...{ kind: ImportItemKind.template, externalId: id, state: ImportItemState.read },
    document: {
      ...{ id, name, title: name, body: readMessage(row), group_id: null },
      update_status: row.word('status', row.word('type', instatusTemplateStates)),
      should_send_notifications: row.flag('notify'),
      components: row.rows('components').map((one) => ({ id: one.id('componentId') })),
    },
  };
}

/** @returns what only the report names. */
function toNamedItem(
  row: InstatusRow,
  kind: ImportItemKind.metric | ImportItemKind.notice,
): IImportItem {
  const id = row.id();
  return {
    ...{ kind, externalId: id, state: ImportItemState.read, document: { id, name: row.name() } },
  };
}

/** What each list has in its rows. */
const listThings: Readonly<Record<InstatusListKind, ListThings>> = {
  [ImportItemKind.outage]: (row) => [{ row, toItem: () => toOutageItem(row) }],
  [ImportItemKind.component]: (row, position, { components }) =>
    listComponentThings(row, position, components),
  [ImportItemKind.incident]: (row, _position, { postmortemIds }) => [
    { row, toItem: () => toIncidentItem(row, postmortemIds) },
  ],
  [ImportItemKind.maintenance]: (row, _position, { maintenanceIds }) => [
    { row, toItem: () => toMaintenanceItem(row, maintenanceIds) },
  ],
  // One that was deleted is no template any more, and a notice that is hidden no notice.
  [ImportItemKind.template]: (row) =>
    row.has('deletedAt') ? [] : [{ row, toItem: () => toTemplateItem(row) }],
  [ImportItemKind.notice]: (row) =>
    row.flag('isHidden') ? [] : [{ row, toItem: () => toNamedItem(row, ImportItemKind.notice) }],
  [ImportItemKind.metric]: (row) => [
    { row, toItem: () => toNamedItem(row, ImportItemKind.metric) },
  ],
};

/** @returns the row of a thing; its name when it has a state that nobody here knows; `null` when the public page does not show it. */
function takeThing({ row, toItem }: IInstatusThing): IImportItem | string | null {
  try {
    return toItem();
  } catch (error) {
    if (error instanceof InstatusWordUnknownException) return row.name();
    throw error;
  }
}

/**
 * Turns the rows of a list into those of the staging table (F50, task 1908).
 *
 * @param kind - the list.
 * @param rows - what one answer had.
 * @param firstPosition - the place of the first of them in the list, from 1.
 * @param shown - what of it the public page shows.
 * @returns what is staged, and what stays behind.
 * @throws {SourceUnreadableException} when a row is not as it should be. Then nothing of the answer is used.
 */
export function takeInstatusRows(
  kind: InstatusListKind,
  rows: readonly InstatusRow[],
  firstPosition: number,
  shown: IInstatusPublicThings,
): IInstatusTaking {
  const things = rows.flatMap((row, place) => listThings[kind](row, firstPosition + place, shown));
  const taken = things.map(takeThing);
  return {
    items: taken.filter((one) => one !== null && typeof one !== 'string'),
    hiddenIds: things.filter((_thing, place) => taken[place] === null).map(({ row }) => row.id()),
    unknownNames: taken.filter((one) => typeof one === 'string'),
  };
}
