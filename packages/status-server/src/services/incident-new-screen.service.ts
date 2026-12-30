import {
  ComponentStatus,
  type IIncidentOpening,
  IncidentState,
  type ITemplateFilling,
  TemplateKind,
} from '@stainlex/status';

import { openIncidentStates } from '../constants/incident-choices.constant.js';
import { incidentWords } from '../constants/incident-words.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import type { IIncidentFormState } from '../interfaces/i-incident-form-state.js';
import type { IIncidentScreenTools } from '../interfaces/i-incident-screen-tools.js';
import type { IIncidentScreenView } from '../interfaces/i-incident-screen-view.js';
import type { IIncidentTimesReading } from '../interfaces/i-incident-times-reading.js';
import type { IIncidentValues } from '../interfaces/i-incident-values.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import type { Route } from '../interfaces/i-route.js';
import type { ISentIncidentForm } from '../interfaces/i-sent-incident-form.js';
import { renderDraftData, renderDraftNote, toReportDraftName } from './form-draft.function.js';
import {
  isFormHeld,
  renderHeldMessage,
  renderSetback,
  repeatForm,
  startForm,
} from './incident-form-state.function.js';
import {
  emptyValues,
  listChangedParts,
  readIncidentForm,
  requireStateOf,
} from './incident-values.function.js';
import { readFormZone, renderZoneMarker } from './person-zone.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { offerTemplates } from './template-offer.function.js';

const path = '/incidents/new';

/** The screen that reports a problem (F50, design appendix §D, screen 2). */
export class IncidentNewScreenService {
  /** @param tools - what the screens of the incidents work with. */
  constructor(private readonly tools: IIncidentScreenTools) {}

  /** @returns the lines for the route table. Only somebody who may post gets the form. */
  buildRoutes(): readonly Route[] {
    const access = { path, role: MemberRole.editor, scope: RouteScope.session } as const;
    return [
      {
        ...access,
        method: 'GET',
        limit: RouteLimit.read,
        handle: async (request, { member }): Promise<Response> => {
          const view = await this.tools.pages.readView(request, member);
          const { picker, filling } = await offerTemplates(
            this.tools.content.templates,
            request,
            view.page.id,
            TemplateKind.incident,
          );
          const message = safeHtml`${renderZoneMarker()}${renderDraftNote()}${picker}`;
          const values = filling === null ? emptyValues : toTemplateValues(filling);
          return this.toResponse(view, startForm(view, emptyValues, values), message);
        },
      },
      {
        ...access,
        method: 'POST',
        limit: RouteLimit.write,
        isRecentSignInNeeded: false,
        handle: (request, context) => this.report(request, context),
      },
    ];
  }

  /**
   * Offers the text of an update again whose incident was deleted meanwhile, as a report of its own.
   *
   * @param view - who wrote it, and the page.
   * @param sent - the form of the update.
   * @returns the screen.
   */
  offerAgain(view: IIncidentScreenView, { values, seen }: ISentIncidentForm): Promise<Response> {
    const isOpen = openIncidentStates.some((state) => String(state) === values.state);
    const kept = {
      ...values,
      name: values.name === '' ? seen.name : values.name,
      state: isOpen ? values.state : emptyValues.state,
    };
    const { deleted: title, deletedText: text } = incidentWords.report;
    const message = renderSetback({ title, text, errors: new Map() });
    return this.toResponse(view, startForm(view, emptyValues, kept), message, 409);
  }

  /** Publishes the incident; or shows the form again with what is wrong, or with what the person is asked. */
  private async report(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const form = await request.formData();
    const pageView = await this.tools.pages.readView(request, member);
    const view = { ...pageView, zone: readFormZone(form, pageView.zone) };
    const sent = readIncidentForm(form);
    if (form.has('isPreview')) {
      return this.toResponse(view, repeatForm(form, sent));
    }
    const reading = this.tools.reports.checkReport(sent, view);
    if (isFormHeld(reading)) {
      const state = repeatForm(form, sent, reading);
      return this.toResponse(view, state, renderHeldMessage(reading), 422);
    }
    return this.publish(form, view, sent, reading);
  }

  /** Opens the incident, and goes on with its screen; or shows the form again, nothing in it lost. */
  private async publish(
    form: FormData,
    view: IIncidentScreenView,
    sent: ISentIncidentForm,
    reading: IIncidentTimesReading,
  ): Promise<Response> {
    const { pages, content, changeForms } = this.tools;
    const { page, member } = view;
    try {
      const { target } = await content.incidents.open(changeForms.readRequest(form, page, member), {
        ...toOpening(sent, reading),
        isTellingWanted: await this.resolveWanted(sent),
      });
      return pages.toRedirect(`/incidents/${target.id}`, sent.values.isOver ? 'past' : 'published');
    } catch (error) {
      const setback = await this.tools.setbacks.describe(error, member, true);
      const state = repeatForm(form, sent, { ...reading, errors: setback.errors });
      const viewNow = await pages.refreshView(view);
      const status = setback.errors.size > 0 ? 422 : 409;
      return this.toResponse(viewNow, state, renderSetback(setback), status);
    }
  }

  /** @returns whether people are told: never of an incident that is over already. */
  private async resolveWanted({ values }: ISentIncidentForm): Promise<boolean | undefined> {
    return values.isOver ? false : this.tools.tells.resolveWanted(values.isTelling);
  }

  private async toResponse(
    view: IIncidentScreenView,
    state: IIncidentFormState,
    message: SafeHtml | string = '',
    status = 200,
  ): Promise<Response> {
    const screen = {
      title: incidentWords.report.title,
      actions: null,
      content: safeHtml`${message}${await this.tools.reports.renderReport(view, {
        path,
        state,
        draft: renderDraftData(
          toReportDraftName(view),
          status === 200 && state.values === state.seen,
        ),
      })}`,
    };
    return this.tools.pages.toResponse(view, screen, status);
  }
}

/** @returns the form of a new report as a template fills it. It names its components, and says that each is degraded. */
function toTemplateValues({
  title,
  body,
  state,
  componentIds,
  isTold,
}: ITemplateFilling): IIncidentValues {
  const statuses = componentIds.map((id) => [id, ComponentStatus.degradedPerformance] as const);
  return {
    ...{ ...emptyValues, name: title, message: body, state },
    ...{ statuses: new Map(statuses), isTelling: isTold },
  };
}

/** @returns the new incident as the form describes it. */
function toOpening(
  sent: ISentIncidentForm,
  { startedAt, endedAt }: IIncidentTimesReading,
): IIncidentOpening {
  const { name, message, isOver, state } = sent.values;
  return {
    ...{ name, message, components: listChangedParts(sent) },
    state: isOver ? IncidentState.resolved : requireStateOf(openIncidentStates, state),
    ...(startedAt === undefined ? {} : { startedAt }),
    ...(endedAt === undefined ? {} : { displayAt: endedAt }),
  };
}
