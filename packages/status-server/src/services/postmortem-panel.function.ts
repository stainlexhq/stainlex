import { type IIncident, IncidentState, type ISitePostmortem } from '@stainlex/status';

import { incidentWords } from '../constants/incident-words.constant.js';
import type { IIncidentScreenView } from '../interfaces/i-incident-screen-view.js';
import { toIncidentPath } from './incident-facts.function.js';
import { formatDay } from './format-day.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { renderUpdateText } from './update-text.function.js';

const words = incidentWords.postmortem;

/** @returns the address of the form that writes or corrects the postmortem of an incident. */
export function toPostmortemPath(incident: Pick<IIncident, 'id'>): string {
  return `${toIncidentPath(incident)}?edit=postmortem`;
}

/**
 * Draws the postmortem of an incident as readers see it.
 *
 * @param view - who looks, and the page.
 * @param incident - the incident.
 * @param postmortem - what was published; `null` for nothing yet.
 * @returns the panel, with the way to correct it for somebody who may; nothing without a postmortem. While the incident is open
 *   again, it says that no reader sees it.
 */
export function renderPostmortem(
  { isEditor, zone }: IIncidentScreenView,
  incident: IIncident,
  postmortem: ISitePostmortem | null,
): SafeHtml | string {
  if (postmortem === null) return '';
  const isShown = incident.state === IncidentState.resolved;
  const edit =
    isEditor && isShown
      ? safeHtml`<a class="panel-link" href="${toPostmortemPath(incident)}">${words.edit}<span class="hidden-text">${words.editOf}</span></a>`
      : '';
  const published = words.published(formatDay(postmortem.publishedAtMs, zone.zoneId));
  return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${words.title}</h2>${edit}</div>
<div class="panel-body"><p class="sub-label">${isShown ? published : words.hiddenWhileOpen}</p>
<div class="small written">${renderUpdateText(postmortem.text)}</div></div>
</section>`;
}
