import type { IIncident } from '@stainlex/status';

import { incidentWords } from '../constants/incident-words.constant.js';
import type { IIncidentContentParts } from '../interfaces/i-incident-content-parts.js';
import type { IIncidentDeletion } from '../interfaces/i-incident-deletion.js';
import type { IIncidentFormState } from '../interfaces/i-incident-form-state.js';
import type { IIncidentScreenView } from '../interfaces/i-incident-screen-view.js';
import type { ISentIncidentForm } from '../interfaces/i-sent-incident-form.js';
import {
  isOpenIncident,
  isPublicIncident,
  renderOnPage,
  toIncidentPath,
} from './incident-facts.function.js';
import { describeCounts } from './delivery-count.service.js';
import { rebaseForm, startForm } from './incident-form-state.function.js';
import { toIncidentValues } from './incident-values.function.js';
import { renderPostmortem } from './postmortem-panel.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { update: updateWords } = incidentWords;

/** Puts the panels of the screen of an incident together (F50, design appendix §D, screen 3). */
export class IncidentContentService {
  /** @param parts - what draws the panels, and what is read for them. */
  constructor(private readonly parts: IIncidentContentParts) {}

  /**
   * Draws an incident as it is now, with what its state asks for.
   *
   * @param view - who looks, and the page.
   * @param incident - the incident.
   * @param deletion - the question before it is deleted, when that was answered already.
   * @returns the panels.
   */
  async renderIncident(
    view: IIncidentScreenView,
    incident: IIncident,
    deletion?: IIncidentDeletion,
  ): Promise<SafeHtml> {
    if (view.isEditor && isOpenIncident(incident)) {
      const state = startForm(view, toIncidentValues(incident, view.zone.zoneId));
      const checks = await this.parts.checks.read(incident.id);
      const form = await this.parts.panels.renderUpdateForm(
        ...([view, incident, state, checks.failingNames] as const),
      );
      const offer = await this.parts.recoveries.renderOffer(view, incident, checks);
      const trouble = await this.parts.mailTroubles.renderNote(view);
      return safeHtml`${trouble}${offer}${await this.renderBeside(view, incident, form, deletion)}`;
    }
    if (isPublicIncident(incident)) {
      return this.renderFacts(view, incident, deletion);
    }
    return this.renderBeside(view, incident, await this.parts.panels.renderDraft(view, incident));
  }

  /**
   * Draws the form for an update alone, with a warning while the checks fail.
   *
   * @param view - who looks, and the page.
   * @param incident - the incident, which readers see already.
   * @param state - the form.
   * @returns the panel.
   */
  async renderUpdateForm(
    view: IIncidentScreenView,
    incident: IIncident,
    state: IIncidentFormState,
  ): Promise<SafeHtml> {
    const { failingNames } = await this.parts.checks.read(incident.id);
    return this.parts.panels.renderUpdateForm(view, incident, state, failingNames);
  }

  /**
   * Draws a panel with what the incident is now beside it.
   *
   * @param view - who looks, and the page.
   * @param incident - the incident.
   * @param panel - the panel.
   * @param deletion - the question before it is deleted, when that was answered already.
   * @returns the panels.
   */
  async renderBeside(
    view: IIncidentScreenView,
    incident: IIncident,
    panel: SafeHtml,
    deletion?: IIncidentDeletion,
  ): Promise<SafeHtml> {
    const onPage = isPublicIncident(incident) ? await this.renderOnPage(view, incident) : '';
    return safeHtml`<div class="columns columns-even">
${panel}
<div class="stack">
${onPage}
${await this.parts.log.renderLog(view, incident)}
</div>
</div>
${this.parts.deletions.renderDeletion(view, incident, deletion)}`;
  }

  /**
   * Draws both versions after somebody else came first: the person's own on the left, the page's on the right.
   *
   * @param view - the page as it is now.
   * @param incident - the incident as it is now.
   * @param sent - the person's form.
   * @returns the panels. The text is there whatever the incident has become.
   */
  async renderBothVersions(
    view: IIncidentScreenView,
    incident: IIncident,
    sent: ISentIncidentForm,
  ): Promise<SafeHtml> {
    const state = rebaseForm(view, incident, sent);
    const path = toIncidentPath(incident);
    if (!isPublicIncident(incident)) {
      const wayOut = safeHtml`<a class="button button-quiet" href="${path}">${updateWords.leaveMineOut}</a>`;
      return this.parts.reports.renderReport(view, { path, state, action: 'publishText', wayOut });
    }
    return safeHtml`<div class="columns columns-even">
${await this.renderUpdateForm(view, incident, state)}
${await this.renderUpdates(view, incident)}
</div>`;
  }

  /** @returns the updates as on the page, each with what became of telling people of it. */
  private async renderUpdates(view: IIncidentScreenView, incident: IIncident): Promise<SafeHtml> {
    const { deliveryCounts, tells } = this.parts;
    const offer = await tells.findOffer(view.page.id, []);
    if (offer === null) return renderOnPage(view, incident);
    const told = await deliveryCounts.listTold(incident.id);
    const byUpdate = new Map(told.map((one) => [one.occasion, one]));
    return renderOnPage(view, incident, ({ id }) => describeCounts(byUpdate.get(id)));
  }

  /** @returns an incident for somebody who only looks, or that is over. */
  private async renderFacts(
    view: IIncidentScreenView,
    incident: IIncident,
    deletion?: IIncidentDeletion,
  ): Promise<SafeHtml> {
    return safeHtml`<div class="columns columns-even">
<div class="stack">
${await this.renderOnPage(view, incident)}
</div>
${await this.parts.log.renderLog(view, incident)}
</div>
${this.parts.deletions.renderDeletion(view, incident, deletion)}`;
  }

  /** @returns what readers see of an incident: its postmortem, if it has one, and its updates, as on the page. */
  private async renderOnPage(view: IIncidentScreenView, incident: IIncident): Promise<SafeHtml> {
    const postmortem = await this.parts.postmortems.read(view.page.id, incident.id);
    const withdrawal =
      postmortem === null ? '' : this.parts.deletions.renderWithdrawal(view, incident);
    return safeHtml`${renderPostmortem(view, incident, postmortem)}
${withdrawal}
${await this.renderUpdates(view, incident)}`;
  }
}
