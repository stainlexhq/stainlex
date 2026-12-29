import {
  formatWindow,
  type IDowntimeListEntry,
  IncidentState,
  joinNames,
  type PageState,
  type PageTimeService,
} from '@stainlex/status';

import { endedStates, runningStates } from '../constants/downtime-choices.constant.js';
import { downtimeWords } from '../constants/downtime-words.constant.js';
import { incidentWords } from '../constants/incident-words.constant.js';
import type { IAdminMessage } from '../interfaces/i-admin-message.js';
import type { IDowntimeScreenView } from '../interfaces/i-downtime-screen-view.js';
import { renderMark } from './incident-preview.function.js';
import { formatClockBeside } from './incident-time.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { due: dueWords, list: listWords } = downtimeWords;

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

/**
 * Finds what somebody has to do because a planned time has passed.
 *
 * @param downtime - the downtime; one that is over has nothing left to do.
 * @param nowMs - now.
 * @returns what has passed and what to do; `null` while nothing has.
 */
export function findDueAct(
  downtime: Pick<IDowntimeListEntry, 'state' | 'scheduledFor' | 'scheduledUntil'>,
  nowMs: number,
): Omit<IAdminMessage, 'tone'> | null {
  if (isEnded(downtime)) {
    return null;
  }
  const isOver = downtime.scheduledUntil <= nowMs;
  if (isRunning(downtime)) {
    return isOver ? { title: dueWords.endTitle, text: dueWords.endText } : null;
  }
  if (isOver) {
    return { title: dueWords.overTitle, text: dueWords.overText };
  }
  return downtime.scheduledFor <= nowMs
    ? { title: dueWords.startTitle, text: dueWords.startText }
    : null;
}

/**
 * Draws one downtime in a list, with a link to its screen.
 *
 * @param pageTime - writes days and times.
 * @param view - the page, and the person's zone.
 * @param entry - the downtime.
 * @returns the row, such as `Sun 10 Jan, 22:00 to 23:00. Payments API.`
 */
export function renderDowntimeRow(
  pageTime: PageTimeService,
  view: IDowntimeScreenView,
  entry: IDowntimeListEntry,
): SafeHtml {
  const { zone, nowMs } = view;
  const time = isRunning(entry)
    ? listWords.until(formatClockBeside(entry.scheduledUntil, nowMs, zone.zoneId))
    : formatWindow(pageTime, toShownWindow(entry), zone.zoneId, nowMs);
  const names = joinNames(listComponentNames(view, entry));
  const text = names === '' ? `${time}.` : `${time}. ${names}.`;
  return safeHtml`<li><div><a class="row-title" href="${toDowntimePath(entry)}">${entry.name}</a><p>${text}</p></div>${renderDowntimeState(entry.state)}</li>
`;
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
