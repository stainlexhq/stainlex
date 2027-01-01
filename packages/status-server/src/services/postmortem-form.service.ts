import { EditedMeanwhileException, IncidentState, type ISitePostmortem } from '@stainlex/status';

import { incidentWords } from '../constants/incident-words.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IIncidentFormState } from '../interfaces/i-incident-form-state.js';
import type { IIncidentRequest } from '../interfaces/i-incident-request.js';
import type { IIncidentScreenTools } from '../interfaces/i-incident-screen-tools.js';
import type { IIncidentValues } from '../interfaces/i-incident-values.js';
import type { ISentIncidentForm } from '../interfaces/i-sent-incident-form.js';
import { renderDraftData, toPostmortemDraftName } from './form-draft.function.js';
import { renderPanel, toIncidentPath } from './incident-facts.function.js';
import {
  isFormHeld,
  renderHeldMessage,
  renderSetback,
  repeatForm,
  startForm,
} from './incident-form-state.function.js';
import { checkMessage, readIncidentForm, toIncidentValues } from './incident-values.function.js';
import { renderZoneData } from './person-zone.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { postmortem: words, update: updateWords } = incidentWords;

/** What the form is about: who asks, the incident, and the postmortem it has. */
interface IPostmortemSubject extends Omit<IIncidentRequest, 'form'> {
  present: ISitePostmortem | null;
}

/** Writes, corrects and takes back the postmortem of a resolved incident (F50, design part 2 §7, SP-45). */
export class PostmortemFormService {
  /** @param tools - what the screens of the incidents work with. */
  constructor(private readonly tools: IIncidentScreenTools) {}

  /**
   * Shows the form, with the text that is on the page.
   *
   * @param request - who asks, and the incident.
   * @returns the screen.
   * @throws {RequestRefusedException} 404 for an incident that is not resolved.
   */
  async show(request: Omit<IIncidentRequest, 'form'>): Promise<Response> {
    const subject = await this.read(request);
    return this.toResponse(subject, startForm(subject.view, toPresentValues(subject)));
  }

  /**
   * Publishes the text; or shows the form again with what is wrong or changed, the text in it. A text that is on the page
   * already writes nothing.
   *
   * @param request - the form and the incident.
   * @returns the answer.
   */
  async publish(request: IIncidentRequest): Promise<Response> {
    const { form, incident } = request;
    const sent = readIncidentForm(form);
    if (form.has('isPreview')) {
      return this.toResponse(await this.read(request), repeatForm(form, sent));
    }
    const notes = {
      ...{ errors: checkMessage(sent.values), question: null, readBack: '', isTimeAsked: false },
    };
    if (isFormHeld(notes)) {
      const subject = await this.read(request);
      return this.toResponse(subject, repeatForm(form, sent, notes), renderHeldMessage(notes), 422);
    }
    try {
      await this.write(request, sent.values.message);
    } catch (error) {
      return this.showUnsaved(error, request, sent);
    }
    return this.tools.pages.toRedirect(toIncidentPath(incident), 'postmortem');
  }

  /**
   * Takes the postmortem off the page; or shows the incident as it is now, with why not.
   *
   * @param request - the form and the incident, which may be open again.
   * @returns the answer.
   */
  async withdraw({ form, incident, view: viewBefore }: IIncidentRequest): Promise<Response> {
    const { changeForms, content, contents, pages, setbacks } = this.tools;
    const { member, page } = viewBefore;
    try {
      const request = changeForms.readRequest(form, page, member);
      await content.postmortems.withdraw(request, incident.id);
      return pages.toRedirect(toIncidentPath(incident), 'postmortemWithdrawn');
    } catch (error) {
      const setback = await setbacks.describe(error, member, false);
      const view = await pages.refreshView(viewBefore);
      const incidentNow = await pages.requireIncident(view, incident.id);
      return pages.toIncidentResponse(view, incidentNow, {
        content: safeHtml`${renderSetback(setback)}${await contents.renderIncident(view, incidentNow)}`,
        status: 409,
      });
    }
  }

  private async write({ form, incident, view }: IIncidentRequest, text: string): Promise<void> {
    const { changeForms, content } = this.tools;
    const present = await content.postmortems.read(view.page.id, incident.id);
    if (present?.text === text) return;
    const request = changeForms.readRequest(form, view.page, view.member);
    await content.postmortems.publish(request, incident.id, text);
  }

  /** Reads what the form is about. Only a resolved incident takes a postmortem. */
  private async read({
    view,
    incident,
  }: Omit<IIncidentRequest, 'form'>): Promise<IPostmortemSubject> {
    if (incident.state !== IncidentState.resolved) throw new RequestRefusedException(404);
    const present = await this.tools.content.postmortems.read(view.page.id, incident.id);
    return { view, incident, present };
  }

  /** Shows the form again, with the person's own text, over what became of the incident meanwhile. */
  private async showUnsaved(
    error: unknown,
    { incident, view: viewBefore }: IIncidentRequest,
    sent: ISentIncidentForm,
  ): Promise<Response> {
    const { content, pages, setbacks } = this.tools;
    const setback = await setbacks.describe(error, viewBefore.member, true);
    const view = await pages.refreshView(viewBefore);
    const incidentNow = await pages.requireIncident(view, incident.id);
    const present = await content.postmortems.read(view.page.id, incident.id);
    const subject = { view, incident: incidentNow, present };
    const seen = toPresentValues(subject);
    const state = startForm(view, seen, { ...seen, message: sent.values.message });
    const isConflict = error instanceof EditedMeanwhileException;
    return this.toResponse(subject, { ...state, isConflict }, renderSetback(setback), 409);
  }

  private async toResponse(
    subject: IPostmortemSubject,
    state: IIncidentFormState,
    message: SafeHtml | string = '',
    status = 200,
  ): Promise<Response> {
    const { view, incident } = subject;
    const panel = this.renderForm(subject, state);
    const content = await this.tools.contents.renderBeside(view, incident, panel);
    return this.tools.pages.toIncidentResponse(view, incident, {
      content: safeHtml`${message}${content}`,
      status,
    });
  }

  private renderForm(
    { view, incident, present }: IPostmortemSubject,
    state: IIncidentFormState,
  ): SafeHtml {
    const { fields } = this.tools;
    const path = toIncidentPath(incident);
    const isFresh = state.values.message === (present?.text ?? '') && !state.isConflict;
    const end = {
      consequence: present === null ? words.publishWill : words.editWill,
      buttonLabel: present === null ? words.publish : updateWords.save,
      confirmLabel: '',
      wayOut: safeHtml`<a class="button button-quiet" href="${path}">${state.isConflict ? updateWords.leaveChangeOut : words.cancel}</a>`,
    };
    return renderPanel(
      present === null ? words.write : words.change,
      safeHtml`<form method="post" action="${path}" autocomplete="off" data-incident${renderZoneData(view)}${renderDraftData(toPostmortemDraftName(view, incident.id), isFresh)}>
${fields.renderHidden(view, state, { action: 'publishPostmortem' })}
<div class="form-section">${fields.renderMessage(state, words.text, 12)}
${fields.renderTextPreview(state)}</div>
${fields.renderEnd(state.notes, end)}
</form>`,
    );
  }
}

/** @returns what the field holds at first: what is on the page. */
function toPresentValues({ incident, present, view }: IPostmortemSubject): IIncidentValues {
  const values = toIncidentValues(incident, view.zone.zoneId);
  return { ...values, message: present?.text ?? '' };
}
