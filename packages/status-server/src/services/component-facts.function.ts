import {
  type ComponentStatus,
  type IComponent,
  type IIncidentClaim,
  pageWords,
  stateByStatus,
} from '@stainlex/status';

import { componentWords } from '../constants/component-words.constant.js';
import type { IComponentScreenView } from '../interfaces/i-component-screen-view.js';
import { renderIcon } from './admin-icon.function.js';
import { renderMessage } from './admin-message.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { formatTypedDay } from './typed-day.function.js';

const { fields, list } = componentWords;

/** @returns the address of a component's own screen. */
export function toComponentPath({ id }: Pick<IComponent, 'id'>): string {
  return `/components/${id}`;
}

/** @returns a status as its mark and its word (F50, look guide §7). */
export function renderStatus(status: ComponentStatus): SafeHtml {
  const state = stateByStatus[status];
  return safeHtml`<span class="state state-${state}">${renderIcon(state)}${pageWords.statuses[status].label}</span>`;
}

/** @returns links to the incidents and the downtime that claim something, with a comma between them. */
export function renderClaimLinks(claims: readonly IIncidentClaim[]): SafeHtml {
  const links = claims.map(({ kind, incidentId, name }, place) => {
    const folder = kind === 'incident' ? 'incidents' : 'downtime';
    return safeHtml`${place === 0 ? '' : ', '}<a href="/${folder}/${incidentId}">${name}</a>`;
  });
  return safeHtml`${links}`;
}

/** @returns what claims the status the page shows for a component, when that is not its own status alone. */
export function listDecidingClaims(
  { claims }: Pick<IComponentScreenView, 'claims'>,
  { id, shownStatus }: IComponent,
): readonly IIncidentClaim[] {
  return claims.filter(({ componentId, status }) => componentId === id && status === shownStatus);
}

/** @returns one line for a component that is not well: what the page shows, and why; nothing for one that works. */
export function renderTrouble(
  view: IComponentScreenView,
  component: IComponent,
): SafeHtml | string {
  if (stateByStatus[component.shownStatus] === 'ok') {
    return '';
  }
  const claims = listDecidingClaims(view, component);
  const reason =
    claims.length === 0 ? list.byHand : safeHtml`${list.from} ${renderClaimLinks(claims)}`;
  // Somebody who may only look has the status itself at the end of the row.
  const status = view.isEditor ? renderStatus(component.shownStatus) : '';
  return safeHtml`<p class="row-trouble">${status}<span>${reason}</span></p>`;
}

/** @returns one line of a list of facts. */
export function renderFact(label: string, value: SafeHtml | string): SafeHtml {
  return safeHtml`<div><dt>${label}</dt><dd>${value}</dd></div>
`;
}

/**
 * Draws a component as it is now, without a form: for somebody who may only look, and beside a change that was not saved.
 *
 * @param view - the components as they are.
 * @param component - the component.
 * @param title - the heading of the panel.
 * @returns the panel.
 */
export function renderComponentFacts(
  view: IComponentScreenView,
  component: IComponent,
  title: string,
): SafeHtml {
  const group = view.groups.find(({ id }) => id === component.groupId);
  const { startDate, description, isUptimeShown } = component;
  return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${title}</h2></div>
<dl class="details">${renderFact(fields.status, renderStatus(component.shownStatus))}${renderFact(fields.name, component.name)}${renderFact(fields.description, description ?? fields.nothing)}${renderFact(fields.group, group?.name ?? fields.nothing)}${renderFact(fields.startDateLabel, startDate === null ? fields.startDateNone : formatTypedDay(startDate))}${renderFact(fields.uptime, isUptimeShown ? fields.yes : fields.no)}</dl></section>`;
}

/**
 * Draws a component the way readers of the page see it.
 *
 * @param component - the component.
 * @returns the panel. The script keeps the name and the description in step with the form.
 */
export function renderComponentPreview(component: IComponent): SafeHtml {
  return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${componentWords.readersSee}</h2></div>
<div class="panel-body"><div class="preview">${renderStatus(component.shownStatus)}<p class="preview-title" data-mirror="name">${component.name}</p><p class="muted" data-mirror="description">${component.description ?? ''}</p></div></div></section>`;
}

/**
 * Says what setting a status by hand did.
 *
 * @param component - the component as it is after it.
 * @returns the message.
 */
export function renderStatusSet({ name, ownStatus, shownStatus }: IComponent): SafeHtml {
  const { done } = componentWords;
  const { label } = pageWords.statuses[ownStatus];
  const isHeld = shownStatus !== ownStatus;
  const text = isHeld
    ? done.statusHeld(pageWords.statuses[shownStatus].inSentence)
    : done.statusSetText;
  return renderMessage({ tone: 'done', title: done.statusSet(name, label), text });
}
