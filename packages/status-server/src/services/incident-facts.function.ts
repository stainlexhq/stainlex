import {
  buildUsualResolvedMessage,
  type IIncident,
  type IIncidentListEntry,
  type IIncidentUpdate,
  IncidentImpact,
  IncidentState,
  type PageState,
  pageWords,
  resolveIncidentState,
} from '@stainlex/status';

import { formatLength } from '../browser/format-length.js';
import { openIncidentStates } from '../constants/incident-choices.constant.js';
import { incidentWords } from '../constants/incident-words.constant.js';
import type { IIncidentScreenView } from '../interfaces/i-incident-screen-view.js';
import { renderMark } from './incident-preview.function.js';
import { formatClockBeside, formatDayAndClock, renderElapsed } from './incident-time.function.js';
import { describeTimes } from './person-zone.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { renderUpdateText } from './update-text.function.js';

const { head: headWords, list: listWords, update: updateWords } = incidentWords;

/** @returns the address of an incident's own screen. */
export function toIncidentPath({ id }: Pick<IIncident, 'id'>): string {
  return `/incidents/${id}`;
}

/** @returns whether readers see an incident, and it is not over. */
export function isOpenIncident({ state }: Pick<IIncident, 'state'>): boolean {
  return openIncidentStates.includes(state);
}

/** @returns whether readers see an incident. */
export function isPublicIncident(incident: Pick<IIncident, 'state'>): boolean {
  return isOpenIncident(incident) || incident.state === IncidentState.resolved;
}

/**
 * Writes what readers are told when somebody resolves an incident and writes nothing.
 *
 * @param view - the page, whose components are in the page's order.
 * @param incident - the incident, whose components are the ones it is about.
 * @returns the usual sentence of Resolved and the names of those components.
 */
export function buildResolvedText(
  { components }: Pick<IIncidentScreenView, 'components'>,
  incident: Pick<IIncident, 'components'>,
): string {
  const claimed = new Set(incident.components.map(({ id }) => id));
  const names = components.filter(({ id }) => claimed.has(id)).map(({ name }) => name);
  return buildUsualResolvedMessage(names);
}

/** @returns the mark of an incident with the word for its state. */
export function renderIncidentState(incident: Omit<IIncidentListEntry, 'lastUpdateAt'>): SafeHtml {
  const { state, components, impact, impactOverride } = incident;
  const openMark = resolveIncidentState({ components, impact: impactOverride ?? impact });
  const endMark: PageState = state === IncidentState.resolved ? 'ok' : 'unknown';
  const mark = isOpenIncident(incident) ? openMark : endMark;
  return renderMark(mark, incidentWords.states[state] ?? '');
}

/** @returns how bad an incident is, and who says so. */
function describeImpact({ impact, impactOverride }: IIncident): string {
  const shownImpact = impactOverride ?? impact;
  const name =
    shownImpact === IncidentImpact.none ? headWords.noImpact : pageWords.impacts[shownImpact];
  return impactOverride === null ? headWords.impactWorkedOut(name) : headWords.impactByHand(name);
}

/**
 * Draws what stands under the name of an incident: when it started, how bad it is, and how long it lasted.
 *
 * @param view - who looks, and the page.
 * @param incident - the incident.
 * @returns the lines. Only somebody who may change them gets the link that does.
 */
export function renderHeadNote(view: IIncidentScreenView, incident: IIncident): SafeHtml {
  const { startedAt, resolvedAt, state } = incident;
  const { page, zone } = view;
  const started = headWords.started(formatDayAndClock(startedAt, view.nowMs, zone.zoneId));
  const ago = isOpenIncident(incident) ? safeHtml`, ${renderAgo(startedAt, view)}` : '';
  const change =
    view.isEditor && isPublicIncident(incident)
      ? safeHtml` <a href="${toIncidentPath(incident)}?edit=details">${headWords.change}</a>`
      : '';
  const lasted =
    state === IncidentState.resolved && resolvedAt !== null
      ? safeHtml`<p class="big">${headWords.lasted(formatLength(resolvedAt - startedAt))}</p>`
      : '';
  return safeHtml`<p class="muted">${started}${ago}. ${describeImpact(incident)} ${describeTimes(zone, page.timeZone)}${change}</p>${lasted}`;
}

/** @returns how long ago something was, such as `12 minutes ago`. */
function renderAgo(atMs: number, { nowMs }: IIncidentScreenView): SafeHtml {
  return safeHtml`${renderElapsed(atMs, nowMs)} ${headWords.ago}`;
}

/**
 * Says how long an open incident has been open, and when readers heard of it last.
 *
 * @param entry - the incident.
 * @param nowMs - now.
 * @param timeZone - the zone of the times.
 * @returns the text, such as `Open for 12 minutes. Last update 14:26.`
 */
export function renderOpenTime(
  { startedAt, lastUpdateAt }: IIncidentListEntry,
  nowMs: number,
  timeZone: string,
): SafeHtml {
  const lastUpdate = formatClockBeside(lastUpdateAt ?? startedAt, nowMs, timeZone);
  return safeHtml`${listWords.openFor} ${renderElapsed(startedAt, nowMs)}. ${listWords.lastUpdate(lastUpdate)}`;
}

/** @returns one incident in a list, with a link to its screen. */
export function renderIncidentRow(entry: IIncidentListEntry, text: SafeHtml | string): SafeHtml {
  return safeHtml`<li><div><a class="row-title" href="${toIncidentPath(entry)}">${entry.name}</a><p>${text}</p></div>${renderIncidentState(entry)}</li>
`;
}

/** @returns a panel with a heading. */
export function renderPanel(title: string, content: SafeHtml): SafeHtml {
  return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${title}</h2></div>
${content}
</section>`;
}

/**
 * Draws what readers see of an incident now, the newest first.
 *
 * @param view - who looks, and the page.
 * @param incident - the incident.
 * @param describeTold - says what became of telling people of an update; left out when nobody can be told.
 * @returns the panel.
 */
export function renderOnPage(
  view: IIncidentScreenView,
  incident: IIncident,
  describeTold?: (update: IIncidentUpdate) => string,
): SafeHtml {
  const updates = incident.updates.filter(({ isPublic }) => isPublic).toReversed();
  return renderPanel(
    incidentWords.onPage,
    safeHtml`<ol class="timeline">
${updates.map((update, place) => renderUpdate(view, incident, update, { isLast: place === 0, told: describeTold?.(update) ?? '' }))}</ol>`,
  );
}

/** What an update is drawn with besides itself. */
interface IShownUpdate {
  isLast: boolean;
  /** What became of telling people of it; empty when nobody can be told. */
  told: string;
}

/** @returns one update, the last one of an open incident with how long ago it was, and with a link that corrects it for somebody who may. */
function renderUpdate(
  view: IIncidentScreenView,
  incident: IIncident,
  { id, state, body, displayAt, editedAt }: IIncidentUpdate,
  { isLast, told }: IShownUpdate,
): SafeHtml {
  const { isEditor, zone } = view;
  const ago =
    isLast && isOpenIncident(incident)
      ? safeHtml`<span class="timeline-ago">${renderAgo(displayAt, view)}</span>`
      : '';
  const time = formatClockBeside(displayAt, incident.startedAt, zone.zoneId);
  const edited =
    editedAt === null ? '' : safeHtml` <span class="muted">${pageWords.events.edited}</span>`;
  const edit = isEditor
    ? safeHtml`<a class="timeline-edit" href="${`${toIncidentPath(incident)}?edit=${id}`}">${updateWords.edit}<span class="hidden-text">${updateWords.editOf(time)}</span></a>`
    : '';
  return safeHtml`<li class="timeline-item"><p class="timeline-state">${incidentWords.states[state] ?? ''}${edited}</p><p class="timeline-meta">${edit}${ago}<time datetime="${new Date(displayAt).toISOString()}">${time}</time></p><div class="timeline-text written">${renderUpdateText(body)}</div>${told === '' ? '' : safeHtml`<p class="timeline-told">${told}</p>`}</li>
`;
}
