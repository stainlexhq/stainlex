import { IncidentState } from '@stainlex/status';

import { updateStates } from '../constants/incident-choices.constant.js';
import type { IncidentDeed } from '../constants/incident-words.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IIncidentFormState } from '../interfaces/i-incident-form-state.js';
import type { IIncidentRequest } from '../interfaces/i-incident-request.js';
import type { IIncidentScreenTools } from '../interfaces/i-incident-screen-tools.js';
import type { ISentIncidentForm } from '../interfaces/i-sent-incident-form.js';
import { buildResolvedText, isPublicIncident, toIncidentPath } from './incident-facts.function.js';
import {
  renderHeldMessage,
  renderSetback,
  repeatForm,
  startForm,
} from './incident-form-state.function.js';
import {
  checkMessage,
  listChangedParts,
  readIncidentForm,
  requireStateOf,
  toIncidentValues,
} from './incident-values.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/** Posts an update to an incident that readers see, resolves it and opens it again (F50, SP-30, SP-31). */
export class IncidentUpdateService {
  /** @param tools - what the screens of the incidents work with. */
  constructor(private readonly tools: IIncidentScreenTools) {}

  /**
   * Shows the form that opens an incident again. Readers need a text for that, so the person writes one first.
   *
   * @param request - who asks, and the incident.
   * @returns the screen.
   */
  showReopening(request: Omit<IIncidentRequest, 'form'>): Promise<Response> {
    const { view, incident } = request;
    const seen = toIncidentValues(incident, view.zone.zoneId);
    const values = { ...seen, state: IncidentState.investigating };
    return this.showForm(request, startForm(view, seen, values));
  }

  /**
   * Posts the update; or shows the form again with what is wrong, or with both versions.
   *
   * @param request - the form and the incident.
   * @returns the answer.
   */
  async post(request: IIncidentRequest): Promise<Response> {
    const { form, view, incident } = request;
    if (!isPublicIncident(incident)) {
      throw new RequestRefusedException(400);
    }
    const sent = fillResolvedText(readIncidentForm(form), buildResolvedText(view, incident));
    if (form.has('isPreview')) {
      return this.showForm(request, repeatForm(form, sent));
    }
    const errors = checkMessage(sent.values);
    if (errors.size > 0) {
      return this.showFaults(request, sent, errors);
    }
    return this.write(request, sent);
  }

  /** Writes the update and shows the incident; or both versions when somebody else came first. */
  private async write(request: IIncidentRequest, sent: ISentIncidentForm): Promise<Response> {
    const { form, view, incident } = request;
    const { message } = sent.values;
    const state = requireStateOf(updateStates, sent.values.state);
    // What an incident says of its components ends with it, and the form hides them then.
    const components = state === IncidentState.resolved ? [] : listChangedParts(sent);
    const { changeForms, content, pages, tells } = this.tools;
    try {
      const isTellingWanted = await tells.resolveWanted(sent.values.isTelling);
      await content.incidents.update(
        changeForms.readRequest(form, view.page, view.member),
        incident.id,
        { state, message, components, isTellingWanted },
      );
    } catch (error) {
      return this.showUnsaved(error, request, sent);
    }
    return pages.toRedirect(toIncidentPath(incident), describeDeed(sent.seen.state, state));
  }

  /**
   * Shows a form that was not done because of something that happened on the page, with both versions.
   *
   * @param error - what the write threw.
   * @param request - the form and the incident.
   * @param sent - what was read of the form.
   * @returns the screen.
   */
  async showUnsaved(
    error: unknown,
    request: IIncidentRequest,
    sent: ISentIncidentForm,
  ): Promise<Response> {
    const { pages, contents, setbacks } = this.tools;
    const setback = await setbacks.describe(error, request.view.member, true);
    const view = await pages.refreshView(request.view);
    const incident = await pages.requireIncident(view, request.incident.id);
    if (setback.errors.size > 0 && isPublicIncident(incident)) {
      return this.showFaults({ ...request, view, incident }, sent, setback.errors);
    }
    const versions = await contents.renderBothVersions(view, incident, sent);
    return pages.toIncidentResponse(view, incident, {
      content: safeHtml`${renderSetback(setback)}${versions}`,
      status: 409,
    });
  }

  private showFaults(
    request: IIncidentRequest,
    sent: ISentIncidentForm,
    errors: ReadonlyMap<string, string>,
  ): Promise<Response> {
    const notes = { errors, question: null, readBack: sent.readBack, isTimeAsked: false };
    const state = repeatForm(request.form, sent, notes);
    return this.showForm(request, state, renderHeldMessage(notes), 422);
  }

  private async showForm(
    { view, incident }: Omit<IIncidentRequest, 'form'>,
    state: IIncidentFormState,
    message: SafeHtml | string = '',
    status = 200,
  ): Promise<Response> {
    const panel = await this.tools.contents.renderUpdateForm(view, incident, state);
    const content = await this.tools.contents.renderBeside(view, incident, panel);
    return this.tools.pages.toIncidentResponse(view, incident, {
      content: safeHtml`${message}${content}`,
      status,
    });
  }
}

/** @returns the form, with the ready text in the message when Resolved is chosen and nothing is typed. */
function fillResolvedText(sent: ISentIncidentForm, text: string): ISentIncidentForm {
  const { values } = sent;
  const isReady = values.state === String(IncidentState.resolved) && values.message === '';
  return isReady ? { ...sent, values: { ...values, message: text } } : sent;
}

/** @returns what an update did, for the message after it. It follows from the form alone, so a repeat says the same. */
function describeDeed(before: string, after: IncidentState): IncidentDeed {
  if (before === String(after)) {
    return 'posted';
  }
  if (after === IncidentState.resolved) {
    return 'resolved';
  }
  return before === String(IncidentState.resolved) ? 'reopened' : 'posted';
}
