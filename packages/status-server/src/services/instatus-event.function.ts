import { ComponentStatus, IncidentState } from '@stainlex/status';

import {
  instatusImpacts,
  instatusIncidentStates,
  instatusMaintenanceStates,
  instatusPostmortem,
  instatusPublished,
  instatusStatuses,
} from '../constants/instatus-words.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { IStagedIncident, IStagedIncidentUpdate } from '../interfaces/i-staged-documents.js';
import type { InstatusRow } from './instatus-row.service.js';
import { keepMarkdownSigns } from './instatus-text.function.js';
import { keepVisibleHtml } from './visible-html.function.js';

/** An update with what decides its place among the others. */
interface IPlacedUpdate {
  row: InstatusRow;
  state: IncidentState;
  /** When it was said. */
  startedAt: string;
}

/** What an incident and a maintenance have in the same way. */
type CommonParts = Pick<
  IStagedIncident,
  'components' | 'id' | 'impact' | 'impact_override' | 'metadata' | 'name' | 'updated_at'
>;

/** What only a maintenance has, as an incident has it. */
const nothingPlanned = {
  ...{ scheduled_for: null, scheduled_until: null },
  ...{ scheduled_auto_in_progress: false, scheduled_auto_completed: false },
};

/** @returns whether everybody may see something. */
export function isPublished(row: InstatusRow): boolean {
  return row.optionalText('visibilityState') === instatusPublished;
}

/**
 * @returns the text of a message, as HTML in which nothing is left that a reader would not see: the one way of a text into the staging.
 * @remarks `message` is Markdown that Instatus has made of the HTML (raw 21 §4), and holds what is hidden there as if it were not. So one
 *   without the other is refused.
 */
export function readMessage(row: InstatusRow): string {
  if (!row.has('messageHtml') && row.optionalText('message') === '') return '';
  return keepMarkdownSigns(keepVisibleHtml(row.text('messageHtml')));
}

/** @returns the first text when it is not after the second. Both are times in one spelling. */
function toEarlier(time: string, other: string | undefined): string {
  return other !== undefined && other < time ? other : time;
}

/** @returns the updates by their time, and of two at once the one first that was written first. Instatus gives them in no order. */
function sortUpdates(updates: readonly IPlacedUpdate[]): IPlacedUpdate[] {
  return updates
    .toSorted((a, b) => a.row.time('createdAt').localeCompare(b.row.time('createdAt')))
    .toSorted((a, b) => a.startedAt.localeCompare(b.startedAt));
}

/** @returns an update as it is staged, without what it says of components. */
function toStagedUpdate({ row, startedAt, state }: IPlacedUpdate): IStagedIncidentUpdate {
  return {
    ...{ id: row.id(), status: state, body: readMessage(row), affected_components: null },
    // When it was typed in would put one that was added afterwards behind those that came after it.
    ...{ created_at: startedAt, display_at: startedAt },
  };
}

/** @returns the updates of an incident, the oldest first, each with what it says of components and what was said of them before. */
function toIncidentUpdates(updates: readonly IPlacedUpdate[]): IStagedIncidentUpdate[] {
  const said = new Map<string, ComponentStatus>();
  return updates.map((update) => {
    const changes = update.row.rows('statuses').map((one) => {
      const code = one.id();
      const status = one.word('status', instatusStatuses);
      const before = said.get(code) ?? ComponentStatus.operational;
      const percentage = one.numberOrNull('customImpactPercentage');
      said.set(code, status);
      return {
        ...{ code, old_status: before, new_status: status },
        ...(percentage === null ? {} : { own_percentage: percentage }),
      };
    });
    return { ...toStagedUpdate(update), affected_components: changes };
  });
}

function toCommonParts(row: InstatusRow): CommonParts {
  return {
    ...{ id: row.id(), name: row.name(), updated_at: row.time('updatedAt') },
    ...{ impact: row.word('impact', instatusImpacts), impact_override: null, metadata: null },
    // The state that each has now. What it had then is in the updates.
    components: row.rows('components').map((component) => ({
      ...{ id: component.id(), status: component.word('status', instatusStatuses) },
    })),
  };
}

/** @returns the postmortem, which is an update with a state of its own; nothing without one. */
function readPostmortem(
  updates: readonly InstatusRow[],
): Pick<IStagedIncident, 'postmortem_body' | 'postmortem_published_at'> {
  const written = updates.toSorted((a, b) => a.time('started').localeCompare(b.time('started')));
  const [first] = written;
  return first === undefined
    ? { postmortem_body: null, postmortem_published_at: null }
    : {
        postmortem_body: written.map(readMessage).join('\n\n'),
        postmortem_published_at: first.time('started'),
      };
}

/** @returns something that happened, or is planned, as a row of the staging table. */
function toEventItem(document: IStagedIncident): IImportItem<ImportItemKind.incident> {
  return {
    ...{ kind: ImportItemKind.incident, externalId: document.id },
    ...{ state: ImportItemState.read, document },
  };
}

/**
 * Turns an incident of Instatus into one that the import knows (F50, task 1908).
 *
 * @remarks
 * **Its `description` is not looked at:** Instatus writes that by itself, and the public page does not show it.
 *
 * @param row - the incident.
 * @param publicPostmortems - the ids of the updates that are postmortems everybody can read. Any other one is not staged.
 * @returns its row for the staging table; `null` when the public page does not show it, whatever else it has.
 */
export function toIncidentItem(
  row: InstatusRow,
  publicPostmortems: ReadonlySet<string>,
): IImportItem<ImportItemKind.incident> | null {
  if (!isPublished(row)) return null;
  const written = row.rows('updates');
  const isPostmortem = (update: InstatusRow): boolean =>
    update.text('status') === instatusPostmortem;
  const postmortems = written.filter(isPostmortem);
  const publicOnes = postmortems.filter((update) => publicPostmortems.has(update.id()));
  const updates = written
    .filter((update) => !isPostmortem(update))
    .map((update) => ({
      ...{ row: update, state: update.word('status', instatusIncidentStates) },
      startedAt: update.time('started'),
    }));
  return toEventItem({
    ...toCommonParts(row),
    ...nothingPlanned,
    ...readPostmortem(publicOnes),
    ...(publicOnes.length < postmortems.length ? { is_postmortem_unproven: true } : {}),
    ...{ status: row.word('status', instatusIncidentStates), created_at: row.time('started') },
    resolved_at: row.timeOrNull('resolved'),
    incident_updates: toIncidentUpdates(sortUpdates(updates)).toReversed(),
  });
}

/**
 * @returns the updates of a maintenance, the oldest first.
 * @remarks
 * The first one of a maintenance that was typed in afterwards has the time of the typing (raw 21 §5). Nothing is announced after it
 * began, so such a one goes before the others. And when no update says that it is over, the last one gets the time at which it was.
 */
function toMaintenanceUpdates(
  updates: readonly IPlacedUpdate[],
  state: IncidentState,
  resolvedAt: string | null,
): IStagedIncidentUpdate[] {
  const isAnnouncement = (update: IPlacedUpdate): boolean =>
    update.state === IncidentState.scheduled;
  const others = sortUpdates(updates.filter((update) => !isAnnouncement(update)));
  const announcements = sortUpdates(updates.filter(isAnnouncement)).map((update) => ({
    ...update,
    startedAt: toEarlier(update.startedAt, others[0]?.startedAt),
  }));
  const all = [...announcements, ...others];
  const last = all.at(-1);
  const isEndSaid = all.some((update) => update.state === state);
  if (state === IncidentState.completed && !isEndSaid && last && resolvedAt !== null) {
    last.startedAt = resolvedAt;
  }
  return all.map(toStagedUpdate);
}

/**
 * Turns a maintenance of Instatus into one that the import knows (F50, task 1908).
 *
 * @remarks
 * Its state is its own, never that of its last update. One whose start is past and that says `NOTSTARTEDYET` stays planned, as
 * Instatus shows it. One that was over before its start was called off, which `ImportDowntimeService` finds out.
 *
 * @param row - the maintenance.
 * @param publicIds - the ids of those that the public page shows. They do not say themselves who may see them.
 * @returns as {@link toIncidentItem}; only the name of one that the public page did not show.
 */
export function toMaintenanceItem(
  row: InstatusRow,
  publicIds: ReadonlySet<string>,
): IImportItem<ImportItemKind.incident | ImportItemKind.unprovenMaintenance> | null {
  const id = row.id();
  const isMarked = row.has('visibilityState');
  if (!isMarked && !publicIds.has(id)) {
    return {
      ...{ kind: ImportItemKind.unprovenMaintenance, externalId: id, state: ImportItemState.read },
      document: { id, name: row.name() },
    };
  }
  if (isMarked && !isPublished(row)) return null;
  const state = row.word('status', instatusMaintenanceStates);
  const resolvedAt = row.timeOrNull('resolved');
  const updates = row.rows('updates').map((update) => ({
    ...{ row: update, state: update.word('status', instatusMaintenanceStates) },
    startedAt: update.time('started'),
  }));
  return toEventItem({
    ...toCommonParts(row),
    ...{ status: state, created_at: row.time('createdAt'), resolved_at: resolvedAt },
    ...{ scheduled_for: row.time('start'), scheduled_until: row.time('end') },
    scheduled_auto_in_progress: row.flag('autoStart'),
    scheduled_auto_completed: row.flag('autoEnd'),
    ...{ postmortem_body: null, postmortem_published_at: null },
    ...(row.has('recurrence') ? { is_repeated: true } : {}),
    incident_updates: toMaintenanceUpdates(updates, state, resolvedAt).toReversed(),
  });
}
