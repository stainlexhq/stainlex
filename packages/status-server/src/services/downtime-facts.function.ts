import { type IDowntimeListEntry, IncidentState, type PageState } from '@stainlex/status';

import { endedStates, runningStates } from '../constants/downtime-choices.constant.js';
import { incidentWords } from '../constants/incident-words.constant.js';
import type { IDowntimeScreenView } from '../interfaces/i-downtime-screen-view.js';
import { renderMark } from './incident-preview.function.js';
import type { SafeHtml } from './safe-html.function.js';

/** The mark of each state of downtime (F50, look guide §7). */
const marks: Partial<Record<IncidentState, PageState>> = {
  [IncidentState.scheduled]: 'scheduled',
  [IncidentState.inProgress]: 'maintenance',
  [IncidentState.verifying]: 'maintenance',
  [IncidentState.completed]: 'ok',
};

/** @returns the address of a downtime's own screen; of the one that adds downtime when there is none yet. */
export function toDowntimePath(downtime: Pick<IDowntimeListEntry, 'id'> | null): string {
  return downtime === null ? '/downtime/new' : `/downtime/${downtime.id}`;
}

/** @returns whether a downtime has begun and is not over. */
export function isRunning({ state }: Pick<IDowntimeListEntry, 'state'>): boolean {
  return runningStates.includes(state);
}

/** @returns whether a downtime is over, or was never done. */
export function isEnded({ state }: Pick<IDowntimeListEntry, 'state'>): boolean {
  return endedStates.includes(state);
}

/** @returns the mark of a state with its word. */
export function renderDowntimeState(state: IncidentState): SafeHtml {
  return renderMark(marks[state] ?? 'unknown', incidentWords.states[state] ?? '');
}

/** @returns the names of a downtime's components, in the page's order. */
export function listComponentNames(
  { components }: IDowntimeScreenView,
  downtime: Pick<IDowntimeListEntry, 'components'>,
): string[] {
  const ids = new Set(downtime.components.map(({ id }) => id));
  return components.filter(({ id }) => ids.has(id)).map(({ name }) => name);
}

/**
 * Chooses the window that says when a downtime is.
 *
 * @param downtime - the downtime.
 * @returns when it was, once it is completed; else when it is planned.
 */
export function toShownWindow({
  state,
  startedAt,
  resolvedAt,
  scheduledFor,
  scheduledUntil,
}: Omit<IDowntimeListEntry, 'id' | 'name' | 'components'>): readonly [number, number] {
  return state === IncidentState.completed && resolvedAt !== null
    ? [startedAt, resolvedAt]
    : [scheduledFor, scheduledUntil];
}

/** @returns the name under which the browser keeps the form that adds downtime, for one person. */
export function toNewDraftName({ member }: IDowntimeScreenView): string {
  return `downtime ${member.id}`;
}

/** @returns the name under which the browser keeps an update that is being written, for one person. */
export function toUpdateDraftName(
  { member }: IDowntimeScreenView,
  { id }: Pick<IDowntimeListEntry, 'id'>,
): string {
  return `downtime update ${id} ${member.id}`;
}
