import { type IIncident, IncidentOrigin, IncidentState, joinNames } from '@stainlex/status';

import { updateStates } from '../constants/incident-choices.constant.js';
import { incidentWords } from '../constants/incident-words.constant.js';
import { personZoneWords } from '../constants/person-zone.constant.js';
import type { IIncidentFormState } from '../interfaces/i-incident-form-state.js';
import type { IIncidentScreenView } from '../interfaces/i-incident-screen-view.js';
import { renderIcon } from './admin-icon.function.js';
import { renderDraftData, toIncidentDraftName } from './form-draft.function.js';
import { buildResolvedText, toIncidentPath } from './incident-facts.function.js';
import type { IncidentFormService } from './incident-form.service.js';
import { startForm } from './incident-form-state.function.js';
import { describeDraft, renderPreview } from './incident-preview.function.js';
import { formatPlace } from './incident-time.function.js';
import { listConcernedIds, toIncidentValues } from './incident-values.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import type { TellChoiceService } from './tell-choice.service.js';
import { renderAudience, renderTellSentence, renderTellSwitch } from './tell-form.function.js';

const { update: updateWords, draft: draftWords } = incidentWords;

/** Draws what a person came to do on the screen of an incident (F50, design appendix §D, screen 3): the panel on the left. */
export class IncidentPanelService {
  /**
   * @param fields - draws the fields.
   * @param tells - knows who will be told.
   */
  constructor(
    private readonly fields: IncidentFormService,
    private readonly tells: Pick<TellChoiceService, 'findAudience' | 'findOffer' | 'findOfferFor'>,
  ) {}

  /**
   * Draws the form for an update.
   *
   * @param view - who looks, and the page.
   * @param incident - the incident, which readers see already.
   * @param state - the form.
   * @param failingNames - the components whose checks fail now.
   * @returns the panel. After somebody else came first it says so on its buttons.
   */
  async renderUpdateForm(
    view: IIncidentScreenView,
    incident: IIncident,
    state: IIncidentFormState,
    failingNames: readonly string[],
  ): Promise<SafeHtml> {
    const path = toIncidentPath(incident);
    const isFresh = state.values.message === '' && !state.isConflict;
    const offer = await this.tells.findOffer(view.page.id, listConcernedIds(state));
    const end = {
      tellSwitch: safeHtml`${renderTellSwitch(offer, state.values)}${renderAudience(await this.tells.findAudience(view.page.id))}`,
      consequence: safeHtml`${incidentWords.soon}${renderTellSentence(offer)}`,
      buttonLabel: state.isConflict ? updateWords.postAnyway : renderPostLabel(incident),
      confirmLabel: updateWords.post,
      ...(state.isConflict
        ? {
            wayOut: safeHtml`<a class="button button-quiet" href="${path}">${updateWords.leaveMineOut}</a>`,
          }
        : {}),
    };
    return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${state.isConflict ? updateWords.yours : updateWords.title}</h2></div>
<form method="post" action="${path}" autocomplete="off" data-incident data-resolved-text="${buildResolvedText(view, incident)}"${renderDraftData(toIncidentDraftName(view, incident.id), isFresh)}>
${this.fields.renderHidden(view, state, { action: 'update' })}
<div class="form-section">
${this.fields.renderState(state, updateStates)}
${this.fields.renderMessage(state)}
${this.fields.renderTextPreview(state)}
<div class="when-unresolved">${this.fields.renderParts(view, state)}</div>
${this.fields.renderReleasedParts(view, state)}
${renderStillFailing(failingNames)}
</div>
${this.fields.renderEnd(state.notes, end)}
</form>
</section>`;
  }

  /**
   * Draws a draft exactly as readers will see it, with the buttons that decide about it.
   *
   * @param view - who looks, and the page. A reader gets no buttons.
   * @param incident - the draft, also one that recovered or was dismissed.
   * @returns the panel.
   */
  async renderDraft(view: IIncidentScreenView, incident: IIncident): Promise<SafeHtml> {
    const isPast = incident.state === IncidentState.withdrawn;
    const state = isPast ? IncidentState.resolved : IncidentState.investigating;
    const note =
      incident.state === IncidentState.dismissed
        ? ''
        : safeHtml`<span class="small muted">${draftWords.waiting}</span>`;
    return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${describeDraftOrigin(incident)}</h2>${note}</div>
<div class="panel-body"><p class="sub-label">${draftWords.preview(personZoneWords.short(formatPlace(view.page.timeZone)))}</p>
<div class="preview">${renderPreview(describeDraft(view, incident, state))}</div>
</div>
${view.isEditor ? await this.renderDraftButtons(view, incident) : ''}</section>`;
  }

  /** @returns the buttons under a draft. Publishing takes one press, because the text stands right above it. */
  private async renderDraftButtons(
    view: IIncidentScreenView,
    incident: IIncident,
  ): Promise<SafeHtml> {
    const path = toIncidentPath(incident);
    const form = startForm(view, toIncidentValues(incident, view.zone.zoneId));
    const isWaiting = incident.state === IncidentState.draft;
    const isPast = incident.state === IncidentState.withdrawn;
    const dismiss = isWaiting
      ? safeHtml`<button class="button button-quiet" name="action" value="dismiss">${draftWords.dismiss}</button>`
      : '';
    const leave = isPast
      ? safeHtml`<a class="button button-quiet" href="/incidents">${draftWords.leaveIt}</a>`
      : '';
    const footer = isWaiting
      ? safeHtml`
<p class="panel-footer">${draftWords.dismissWill}</p>`
      : '';
    // Nobody is told of what is over already.
    const offer = isPast ? null : await this.tells.findOfferFor(view.page.id, incident);
    return safeHtml`<form class="form-send" method="post" action="${path}" autocomplete="off">
${this.fields.renderHidden(view, form, {})}
<div class="form-send-text">${renderTellSwitch(offer, { isTelling: undefined })}<p>${isPast ? incidentWords.report.nobodyTold : draftWords.publishWill}${renderTellSentence(offer)}</p></div>
<div class="actions">${dismiss}${leave}<a class="button button-secondary" href="${path}?edit=draft">${draftWords.changeText}</a><button class="button" name="action" value="publish">${describePublishing(incident)}</button></div>
</form>${footer}`;
  }
}

/**
 * Draws what the button of an update says, which depends on the state that is chosen. The style shows the one that is right.
 *
 * @param incident - the incident as it is.
 * @returns both labels.
 */
function renderPostLabel({ state }: IIncident): SafeHtml {
  const isOver = state === IncidentState.resolved;
  const [open, resolved] = isOver
    ? [updateWords.reopen, updateWords.post]
    : [updateWords.post, updateWords.resolve];
  return safeHtml`<span class="when-unresolved">${open}</span><span class="when-resolved">${resolved}</span>`;
}

/** @returns what a person should know who resolves an incident while its checks fail; the style shows it then. */
function renderStillFailing(names: readonly string[]): SafeHtml | string {
  if (names.length === 0) {
    return '';
  }
  const title = updateWords.stillFailing(joinNames(names));
  const text = updateWords.stillFailingText(names.length === 1);
  return safeHtml`<div class="message message-ask when-resolved" role="status">${renderIcon('degraded')}<div class="message-body"><p><b>${title}</b> ${text}</p></div></div>`;
}

/** @returns where a draft comes from, or what became of it. */
function describeDraftOrigin({ state, origin }: IIncident): string {
  if (state === IncidentState.withdrawn) {
    return draftWords.recovered;
  }
  if (state === IncidentState.dismissed) {
    return draftWords.dismissed;
  }
  return origin === IncidentOrigin.person ? draftWords.byPerson : draftWords.byMonitor;
}

/** @returns what the button that publishes a draft says. */
function describePublishing({ state }: IIncident): string {
  if (state === IncidentState.withdrawn) {
    return draftWords.publishPast;
  }
  return state === IncidentState.dismissed ? draftWords.publishAfterAll : draftWords.publish;
}
