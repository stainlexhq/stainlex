import { type IContentRequest, type IIncidentFields, IncidentState } from '@stainlex/status';

import { openIncidentStates } from '../constants/incident-choices.constant.js';
import { type IncidentDeed, incidentWords } from '../constants/incident-words.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IIncidentFormState } from '../interfaces/i-incident-form-state.js';
import type { IIncidentRequest } from '../interfaces/i-incident-request.js';
import type { IIncidentScreenTools } from '../interfaces/i-incident-screen-tools.js';
import type { IIncidentTimesReading } from '../interfaces/i-incident-times-reading.js';
import type { IIncidentValues } from '../interfaces/i-incident-values.js';
import type { ISentIncidentForm } from '../interfaces/i-sent-incident-form.js';
import { isPublicIncident, toIncidentPath } from './incident-facts.function.js';
import {
  isFormHeld,
  renderHeldMessage,
  renderSetback,
  repeatForm,
  startForm,
} from './incident-form-state.function.js';
import { findDraftText } from './incident-preview.function.js';
import type { IncidentUpdateService } from './incident-update.service.js';
import {
  listChangedParts,
  readIncidentForm,
  requireStateOf,
  toIncidentValues,
} from './incident-values.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { readTelling } from './tell-form.function.js';

/** Publishes a draft as it is or with another text, or dismisses it (F50, design part 2 §6.5). */
export class IncidentDraftService {
  /**
   * @param tools - what the screens of the incidents work with.
   * @param updates - shows both versions when somebody else came first.
   */
  constructor(
    private readonly tools: IIncidentScreenTools,
    private readonly updates: IncidentUpdateService,
  ) {}

  /**
   * Shows the form that changes the text of a draft before it is published.
   *
   * @param request - who asks, and the draft.
   * @returns the screen.
   * @throws {RequestRefusedException} 404 for an incident that is no draft any more.
   */
  async showText(request: Omit<IIncidentRequest, 'form'>): Promise<Response> {
    const { view, incident } = request;
    if (isPublicIncident(incident)) {
      throw new RequestRefusedException(404);
    }
    const seen = toIncidentValues(incident, view.zone.zoneId);
    const values = {
      ...seen,
      state: IncidentState.investigating,
      message: findDraftText(incident),
      isOver: incident.state === IncidentState.withdrawn,
    };
    return this.toResponse(request, startForm(view, seen, values));
  }

  /**
   * Publishes a draft with the text that stands on the screen; one that recovered, as a past incident.
   *
   * @param request - the form and the draft.
   * @returns the answer.
   */
  publish(request: IIncidentRequest): Promise<Response> {
    const { seen } = readIncidentForm(request.form);
    const path = toIncidentPath(request.incident);
    return seen.state === String(IncidentState.withdrawn)
      ? this.decide(request, IncidentState.resolved, path, 'past')
      : this.decide(request, IncidentState.investigating, path, 'published');
  }

  /**
   * Keeps a draft off the page.
   *
   * @param request - the form and the draft.
   * @returns the answer.
   */
  dismiss(request: IIncidentRequest): Promise<Response> {
    // Its own screen, because the way to take that back is there.
    const path = toIncidentPath(request.incident);
    return this.decide(request, IncidentState.dismissed, path, 'dismissed');
  }

  /**
   * Publishes a draft with another text; or shows the form again with what is wrong, asked or changed.
   *
   * @param request - the form and the draft.
   * @returns the answer.
   */
  async publishText(request: IIncidentRequest): Promise<Response> {
    const { form, view, incident } = request;
    const { pages, reports } = this.tools;
    const sent = readIncidentForm(form);
    if (form.has('isPreview')) {
      return this.toResponse(request, repeatForm(form, sent));
    }
    const reading = reports.checkReport(sent, view);
    if (isFormHeld(reading)) {
      const state = repeatForm(form, sent, reading);
      return this.toResponse(request, state, renderHeldMessage(reading), 422);
    }
    try {
      await this.write(request, sent, reading);
    } catch (error) {
      return this.updates.showUnsaved(error, request, sent);
    }
    return pages.toRedirect(toIncidentPath(incident), sent.values.isOver ? 'past' : 'published');
  }

  /**
   * Writes the title and the start first, while only the team sees them, and then publishes. If the second write fails,
   * readers see nothing of the first.
   */
  private async write(
    request: IIncidentRequest,
    sent: ISentIncidentForm,
    { startedAt, endedAt }: IIncidentTimesReading,
  ): Promise<void> {
    const { incidents } = this.tools.content;
    const { id } = request.incident;
    const { values, seen } = sent;
    const state = values.isOver
      ? IncidentState.resolved
      : requireStateOf(openIncidentStates, values.state);
    const fields: Partial<IIncidentFields> = {
      ...(values.name === seen.name ? {} : { name: values.name }),
      ...(startedAt === undefined ? {} : { startedAt }),
    };
    const publishing = this.readRequest(request);
    let { seenRevision } = publishing;
    if (Object.keys(fields).length > 0) {
      const record = await incidents.change(this.readRequest(request, 'fields'), id, fields);
      seenRevision = record.revision;
    }
    const isTellingWanted = await this.resolveWanted(values);
    await incidents.update({ ...publishing, seenRevision }, id, {
      isTellingWanted,
      ...{ state, message: values.message, components: listChangedParts(sent) },
      ...(endedAt === undefined ? {} : { displayAt: endedAt }),
    });
  }

  /** Gives a draft another state and goes on; or shows what it has become when somebody else came first. */
  private async decide(
    request: IIncidentRequest,
    state: IncidentState,
    nextPath: string,
    done: IncidentDeed,
  ): Promise<Response> {
    const { content, contents, pages, setbacks } = this.tools;
    try {
      const isOver = state === IncidentState.resolved;
      const isTelling = readTelling(request.form);
      await content.incidents.update(this.readRequest(request), request.incident.id, {
        ...{ state, isTellingWanted: await this.resolveWanted({ isOver, isTelling }) },
      });
      return pages.toRedirect(nextPath, done);
    } catch (error) {
      const setback = await setbacks.describe(error, request.view.member, false);
      const view = await pages.refreshView(request.view);
      const incident = await pages.requireIncident(view, request.incident.id);
      return pages.toIncidentResponse(view, incident, {
        content: safeHtml`${renderSetback(setback)}${await contents.renderIncident(view, incident)}`,
        status: 409,
      });
    }
  }

  /** @returns whether people are told: never of an incident that is over already. */
  private async resolveWanted({
    isOver,
    isTelling,
  }: Pick<IIncidentValues, 'isOver' | 'isTelling'>): Promise<boolean | undefined> {
    return isOver ? false : this.tools.tells.resolveWanted(isTelling);
  }

  private readRequest({ form, view }: IIncidentRequest, part?: string): IContentRequest {
    return this.tools.changeForms.readRequest(form, view.page, view.member, part);
  }

  private async toResponse(
    { view, incident }: Omit<IIncidentRequest, 'form'>,
    state: IIncidentFormState,
    message: SafeHtml | string = '',
    status = 200,
  ): Promise<Response> {
    const path = toIncidentPath(incident);
    const wayOut = safeHtml`<a class="button button-quiet" href="${path}">${incidentWords.update.keepAsItIs}</a>`;
    const report = { path, state, action: 'publishText', wayOut };
    return this.tools.pages.toIncidentResponse(view, incident, {
      content: safeHtml`${message}${await this.tools.reports.renderReport(view, report)}`,
      status,
    });
  }
}
