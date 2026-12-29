import type { IIncident } from '@stainlex/status';

import { incidentWords } from '../constants/incident-words.constant.js';
import type { IIncidentDeletion } from '../interfaces/i-incident-deletion.js';
import type { IIncidentScreenView } from '../interfaces/i-incident-screen-view.js';
import type { ISentIncidentForm } from '../interfaces/i-sent-incident-form.js';
import {
  isOpenIncident,
  isPublicIncident,
  renderOnPage,
  toIncidentPath,
} from './incident-facts.function.js';
import { rebaseForm, startForm } from './incident-form-state.function.js';
import type { IncidentDeletionService } from './incident-deletion.service.js';
import type { IncidentLogService } from './incident-log.service.js';
import type { IncidentPanelService } from './incident-panel.service.js';
import type { IncidentReportFormService } from './incident-report-form.service.js';
import { toIncidentValues } from './incident-values.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { update: updateWords } = incidentWords;

/** Puts the panels of the screen of an incident together (F50, design appendix §D, screen 3). */
export class IncidentContentService {
  /**
   * @param panels - draws what the person came to do.
   * @param reports - draws the form of a draft.
   * @param log - tells what the team did.
   * @param deletions - draws the question before an incident is deleted.
   */
  constructor(
    private readonly panels: IncidentPanelService,
    private readonly reports: IncidentReportFormService,
    private readonly log: IncidentLogService,
    private readonly deletions: IncidentDeletionService,
  ) {}

  /**
   * Draws an incident as it is now, with what its state asks for.
   *
   * @param view - who looks, and the page.
   * @param incident - the incident.
   * @param deletion - the question before it is deleted, when that was answered already.
   * @returns the panels.
   */
  renderIncident(
    view: IIncidentScreenView,
    incident: IIncident,
    deletion?: IIncidentDeletion,
  ): Promise<SafeHtml> {
    if (view.isEditor && isOpenIncident(incident)) {
      const state = startForm(view, toIncidentValues(incident, view.page.timeZone));
      const form = this.panels.renderUpdateForm(view, incident, state);
      return this.renderBeside(view, incident, form, deletion);
    }
    if (isPublicIncident(incident)) {
      return this.renderFacts(view, incident, deletion);
    }
    return this.renderBeside(view, incident, this.panels.renderDraft(view, incident));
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
    const onPage = isPublicIncident(incident) ? renderOnPage(view, incident) : '';
    return safeHtml`<div class="columns columns-even">
${panel}
<div class="stack">
${onPage}
${await this.log.renderLog(view, incident)}
</div>
</div>
${this.deletions.renderDeletion(view, incident, deletion)}`;
  }

  /**
   * Draws both versions after somebody else came first: the person's own on the left, the page's on the right.
   *
   * @param view - the page as it is now.
   * @param incident - the incident as it is now.
   * @param sent - the person's form.
   * @returns the panels. The text is there whatever the incident has become.
   */
  renderBothVersions(
    view: IIncidentScreenView,
    incident: IIncident,
    sent: ISentIncidentForm,
  ): Promise<SafeHtml> | SafeHtml {
    const state = rebaseForm(view, incident, sent);
    const path = toIncidentPath(incident);
    if (!isPublicIncident(incident)) {
      const wayOut = safeHtml`<a class="button button-quiet" href="${path}">${updateWords.leaveMineOut}</a>`;
      return this.reports.renderReport(view, { path, state, action: 'publishText', wayOut });
    }
    return safeHtml`<div class="columns columns-even">
${this.panels.renderUpdateForm(view, incident, state)}
${renderOnPage(view, incident)}
</div>`;
  }

  /** @returns an incident for somebody who only looks, or that is over. */
  private async renderFacts(
    view: IIncidentScreenView,
    incident: IIncident,
    deletion?: IIncidentDeletion,
  ): Promise<SafeHtml> {
    return safeHtml`<div class="columns columns-even">
${renderOnPage(view, incident)}
${await this.log.renderLog(view, incident)}
</div>
${this.deletions.renderDeletion(view, incident, deletion)}`;
  }
}
