import type { IIncident } from '@stainlex/status';

import { incidentWords } from '../constants/incident-words.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IIncidentDeletion } from '../interfaces/i-incident-deletion.js';
import type { IIncidentFormServices } from '../interfaces/i-incident-form-services.js';
import type { IIncidentRequest } from '../interfaces/i-incident-request.js';
import type { IIncidentScreenTools } from '../interfaces/i-incident-screen-tools.js';
import type { IIncidentScreenView } from '../interfaces/i-incident-screen-view.js';
import type { IIncidentSetback } from '../interfaces/i-incident-setback.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import type { Route } from '../interfaces/i-route.js';
import { isPublicIncident } from './incident-facts.function.js';
import {
  renderDraftNote,
  renderSentDraft,
  toIncidentDraftName,
  toPostmortemDraftName,
  toReportDraftName,
} from './form-draft.function.js';
import { renderDone, renderSetback } from './incident-form-state.function.js';
import { readIncidentForm } from './incident-values.function.js';
import { assertRecentSignIn } from './route-permission.function.js';
import { readFormZone, renderZoneMarker } from './person-zone.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { readText } from './sent-form.function.js';

/** The screen of one incident or draft (F50, design appendix §D, screen 3). */
export class IncidentScreenService {
  /** What each button does, by the word it sends. */
  private readonly actions: ReadonlyMap<string, (request: IIncidentRequest) => Promise<Response>>;

  /**
   * @param tools - what the screens of the incidents work with.
   * @param formServices - answer its forms.
   */
  constructor(
    private readonly tools: IIncidentScreenTools,
    private readonly formServices: IIncidentFormServices,
  ) {
    const { corrections, drafts, postmortems, updates } = formServices;
    this.actions = new Map([
      ['update', (request): Promise<Response> => updates.post(request)],
      ['publish', (request): Promise<Response> => drafts.publish(request)],
      ['publishText', (request): Promise<Response> => drafts.publishText(request)],
      ['dismiss', (request): Promise<Response> => drafts.dismiss(request)],
      ['correct', (request): Promise<Response> => corrections.save(request)],
      ['publishPostmortem', (request): Promise<Response> => postmortems.publish(request)],
      ['withdrawPostmortem', (request): Promise<Response> => postmortems.withdraw(request)],
      ['delete', (request): Promise<Response> => this.delete(request)],
    ]);
  }

  /** @returns the lines for the route table. Deleting checks the age of the sign-in itself, because the rest does not. */
  buildRoutes(): readonly Route[] {
    const access = { path: '/incidents/<id>', scope: RouteScope.session } as const;
    return [
      {
        ...access,
        method: 'GET',
        role: MemberRole.viewer,
        limit: RouteLimit.read,
        handle: (request, context) => this.show(request, context),
      },
      {
        ...access,
        method: 'POST',
        role: MemberRole.editor,
        limit: RouteLimit.write,
        isRecentSignInNeeded: false,
        handle: (request, context) => this.change(request, context),
      },
    ];
  }

  private async show(
    request: Request,
    { member, parameters }: IMemberRouteContext,
  ): Promise<Response> {
    const { pages, contents } = this.tools;
    const view = await pages.readView(request, member);
    const incident = await pages.requireIncident(view, parameters.get('id') ?? '');
    const edit = new URL(request.url).searchParams.get('edit');
    if (edit !== null && view.isEditor) {
      return this.showForm({ view, incident }, edit);
    }
    return pages.toIncidentResponse(view, incident, {
      content: safeHtml`${renderZoneMarker()}${renderDraftNote()}${await contents.renderIncident(view, incident)}`,
      message: safeHtml`${renderDone(request, await this.describeTold(request, view, incident))}${renderSentForm(request, view, incident)}`,
    });
  }

  /** @returns who is told of what was done last; nothing for a deed that tells nobody by its nature. */
  private describeTold(
    { url }: Request,
    { page }: IIncidentScreenView,
    incident: IIncident,
  ): Promise<string> {
    const done = new URL(url).searchParams.get('done') ?? '';
    const isTelling = ['published', 'posted', 'resolved', 'reopened'].includes(done);
    return isTelling ? this.tools.tells.describeTold(page.id, incident) : Promise.resolve('');
  }

  /** Shows one of the forms that are not on the screen at first. */
  private showForm(
    request: Omit<IIncidentRequest, 'form'>,
    edit: string,
  ): Response | Promise<Response> {
    if (edit === 'draft') {
      return this.formServices.drafts.showText(request);
    }
    if (edit === 'postmortem') {
      return this.formServices.postmortems.show(request);
    }
    if (edit === 'reopen' && isPublicIncident(request.incident)) {
      return this.formServices.updates.showReopening(request);
    }
    return this.formServices.corrections.show(request, edit === 'details' ? null : edit);
  }

  private async change(
    request: Request,
    { member, parameters }: IMemberRouteContext,
  ): Promise<Response> {
    const form = await request.formData();
    const { pages, content } = this.tools;
    const pageView = await pages.readView(request, member);
    const view = { ...pageView, zone: readFormZone(form, pageView.zone) };
    const incident = await content.incidents.read(view.page.id, parameters.get('id') ?? '');
    return incident === null
      ? this.answerGone(form, view)
      : this.changeIncident({ form, view, incident });
  }

  /** Does what the pressed button says. */
  private changeIncident(request: IIncidentRequest): Promise<Response> {
    const act = this.actions.get(readText(request.form, 'action'));
    if (act === undefined) throw new RequestRefusedException(400);
    return act(request);
  }

  /**
   * Answers a form whose incident is not there any more. A second press on "Delete incident" did what was asked; a text is
   * offered as a new report, so that it is not lost.
   */
  private answerGone(form: FormData, view: IIncidentScreenView): Response | Promise<Response> {
    if (readText(form, 'action') === 'delete') {
      return this.tools.pages.toRedirect('/incidents', 'deleted');
    }
    const sent = readIncidentForm(form);
    if (sent.values.message === '') {
      throw new RequestRefusedException(404);
    }
    return this.formServices.reports.offerAgain(view, sent);
  }

  /** Deletes the incident, once the person has typed its name; or asks again. */
  private async delete({ form, view, incident }: IIncidentRequest): Promise<Response> {
    const { changeForms, content, pages, setbacks } = this.tools;
    assertRecentSignIn(view.member);
    const typedName = readText(form, 'typedName');
    if (toComparableName(typedName) !== toComparableName(incident.name)) {
      return this.askAgain(incident, view, {
        typedName,
        error: incidentWords.delete.otherName,
      });
    }
    try {
      const request = changeForms.readRequest(form, view.page, view.member);
      await content.incidents.delete(request, incident.id);
      return pages.toRedirect('/incidents', 'deleted');
    } catch (error) {
      const setback = await setbacks.describe(error, view.member, false);
      const viewNow = await pages.refreshView(view);
      const incidentNow = await pages.requireIncident(viewNow, incident.id);
      return this.askAgain(incidentNow, viewNow, { typedName }, setback);
    }
  }

  /** Shows the question again with what was typed, and what is wrong with it or what happened meanwhile. */
  private async askAgain(
    incident: IIncident,
    view: IIncidentScreenView,
    deletion: IIncidentDeletion,
    setback?: IIncidentSetback,
  ): Promise<Response> {
    const { pages, contents } = this.tools;
    const message = setback === undefined ? '' : renderSetback(setback);
    return pages.toIncidentResponse(view, incident, {
      content: safeHtml`${message}${await contents.renderIncident(view, incident, deletion)}`,
      status: setback === undefined ? 422 : 409,
    });
  }
}

/** @returns a name as a person reads it: a browser shows any number of spaces as one. */
function toComparableName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/** @returns the marks of the drafts whose form has just done its work, by the deed in the address; nothing for another one. */
function renderSentForm(
  { url }: Request,
  view: IIncidentScreenView,
  { id }: IIncident,
): SafeHtml | string {
  const done = new URL(url).searchParams.get('done') ?? '';
  if (['published', 'past'].includes(done)) {
    return renderSentDraft(toReportDraftName(view));
  }
  if (done === 'postmortem') {
    return renderSentDraft(toPostmortemDraftName(view, id));
  }
  const isUpdate = ['posted', 'resolved', 'reopened'].includes(done);
  return isUpdate ? renderSentDraft(toIncidentDraftName(view, id)) : '';
}
