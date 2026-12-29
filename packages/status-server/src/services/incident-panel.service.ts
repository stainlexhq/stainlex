import { type IIncident, IncidentOrigin, IncidentState } from '@stainlex/status';

import { updateStates } from '../constants/incident-choices.constant.js';
import { incidentWords } from '../constants/incident-words.constant.js';
import type { IIncidentFormState } from '../interfaces/i-incident-form-state.js';
import type { IIncidentScreenView } from '../interfaces/i-incident-screen-view.js';
import { toIncidentPath } from './incident-facts.function.js';
import type { IncidentFormService } from './incident-form.service.js';
import { startForm } from './incident-form-state.function.js';
import { describeDraft, renderPreview } from './incident-preview.function.js';
import { toIncidentValues } from './incident-values.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { update: updateWords, draft: draftWords } = incidentWords;

/** Draws what a person came to do on the screen of an incident (F50, design appendix §D, screen 3): the panel on the left. */
export class IncidentPanelService {
  /** @param fields - draws the fields. */
  constructor(private readonly fields: IncidentFormService) {}

  /**
   * Draws the form for an update.
   *
   * @param view - who looks, and the page.
   * @param incident - the incident, which readers see already.
   * @param state - the form.
   * @returns the panel. After somebody else came first it says so on its buttons.
   */
  renderUpdateForm(
    view: IIncidentScreenView,
    incident: IIncident,
    state: IIncidentFormState,
  ): SafeHtml {
    const path = toIncidentPath(incident);
    const end = {
      consequence: incidentWords.soon,
      buttonLabel: state.isConflict ? updateWords.postAnyway : updateWords.post,
      confirmLabel: updateWords.post,
      ...(state.isConflict
        ? {
            wayOut: safeHtml`<a class="button button-quiet" href="${path}">${updateWords.leaveMineOut}</a>`,
          }
        : {}),
    };
    return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${state.isConflict ? updateWords.yours : updateWords.title}</h2></div>
<form method="post" action="${path}" autocomplete="off" data-incident>
${this.fields.renderHidden(view, state, { action: 'update' })}
<div class="form-section">
${this.fields.renderState(state, updateStates)}
${this.fields.renderMessage(state)}
${this.fields.renderTextPreview(state)}
${this.fields.renderParts(view, state)}
</div>
${this.fields.renderEnd(state.notes, end)}
</form>
</section>`;
  }

  /**
   * Draws a draft exactly as readers will see it, with the buttons that decide about it.
   *
   * @param view - who looks, and the page. A reader gets no buttons.
   * @param incident - the draft, or one that recovered before anyone published it.
   * @returns the panel.
   */
  renderDraft(view: IIncidentScreenView, incident: IIncident): SafeHtml {
    const isWithdrawn = incident.state === IncidentState.withdrawn;
    const state = isWithdrawn ? IncidentState.resolved : IncidentState.investigating;
    const madeBy =
      incident.origin === IncidentOrigin.person ? draftWords.byPerson : draftWords.byMonitor;
    return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${isWithdrawn ? draftWords.recovered : madeBy}</h2><span class="small muted">${draftWords.waiting}</span></div>
<div class="panel-body"><p class="sub-label">${draftWords.preview}</p>
<div class="preview">${renderPreview(describeDraft(view, incident, state))}</div>
</div>
${view.isEditor ? this.renderDraftButtons(view, incident, isWithdrawn) : ''}</section>`;
  }

  /** @returns the buttons under a draft. Publishing takes one press, because the text stands right above it. */
  private renderDraftButtons(
    view: IIncidentScreenView,
    incident: IIncident,
    isWithdrawn: boolean,
  ): SafeHtml {
    const path = toIncidentPath(incident);
    const form = startForm(view, toIncidentValues(incident, view.page.timeZone));
    const leave = isWithdrawn
      ? safeHtml`<a class="button button-quiet" href="/incidents">${draftWords.leaveIt}</a>`
      : safeHtml`<button class="button button-quiet" name="action" value="dismiss">${draftWords.dismiss}</button>`;
    const publishLabel = isWithdrawn ? draftWords.publishPast : draftWords.publish;
    const footer = isWithdrawn
      ? ''
      : safeHtml`
<p class="panel-footer">${draftWords.dismissWill}</p>`;
    return safeHtml`<form class="form-send" method="post" action="${path}" autocomplete="off">
${this.fields.renderHidden(view, form, {})}
<p>${isWithdrawn ? incidentWords.report.nobodyTold : draftWords.publishWill}</p>
<div class="actions">${leave}<a class="button button-secondary" href="${path}?edit=draft">${draftWords.changeText}</a><button class="button" name="action" value="publish">${publishLabel}</button></div>
</form>${footer}`;
  }

  /**
   * Draws a text that has nowhere to go any more, so that the person can still copy it.
   *
   * @param message - the text.
   * @returns the panel.
   */
  renderKeptText(message: string): SafeHtml {
    return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${incidentWords.conflict.yourText}</h2></div>
<div class="form-section"><textarea class="input" rows="4" readonly aria-label="${incidentWords.conflict.yourText}">
${message}</textarea></div></section>`;
  }

  /** @returns a draft a person waved away, as readers would have seen it. */
  renderDismissed(view: IIncidentScreenView, incident: IIncident): SafeHtml {
    const preview = describeDraft(view, incident, IncidentState.investigating);
    return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${draftWords.neverOnPage}</h2></div>
<div class="panel-body"><div class="preview">${renderPreview(preview)}</div></div></section>`;
  }
}
