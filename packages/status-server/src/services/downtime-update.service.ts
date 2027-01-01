import type { IDowntime } from '@stainlex/status';

import { runningStates } from '../constants/downtime-choices.constant.js';
import type { IDowntimeAnswer } from '../interfaces/i-downtime-answer.js';
import type { IDowntimeRequest } from '../interfaces/i-downtime-request.js';
import type { IDowntimeScreenTools } from '../interfaces/i-downtime-screen-tools.js';
import type { IDowntimeScreenView } from '../interfaces/i-downtime-screen-view.js';
import type { IIncidentFormState } from '../interfaces/i-incident-form-state.js';
import type { ISentIncidentForm } from '../interfaces/i-sent-incident-form.js';
import { startUpdate } from './downtime-content.service.js';
import { isRunning } from './downtime-facts.function.js';
import { renderHeldMessage, renderSetback, repeatForm } from './incident-form-state.function.js';
import { checkMessage, readIncidentForm, requireStateOf } from './incident-values.function.js';
import { safeHtml } from './safe-html.function.js';

/** Posts updates of a downtime that is running (F50, SP-53). */
export class DowntimeUpdateService {
  /** @param tools - what the downtime screens work with. */
  constructor(private readonly tools: IDowntimeScreenTools) {}

  /**
   * Posts the update; or shows the form again with what is wrong, or with what came first.
   *
   * @param request - the form and the downtime.
   * @returns the answer.
   */
  async post(request: IDowntimeRequest): Promise<Response> {
    const { form, view, downtime } = request;
    const sent = readIncidentForm(form);
    if (form.has('isPreview')) {
      return this.toResponse(view, downtime, repeatForm(form, sent));
    }
    const errors = checkMessage(sent.values);
    if (errors.size > 0) {
      const notes = { errors, question: null, readBack: '', isTimeAsked: false };
      const answer = { message: renderHeldMessage(notes), status: 422 };
      return this.toResponse(view, downtime, repeatForm(form, sent, notes), answer);
    }
    return this.write(request, sent);
  }

  /** Writes the update and shows the downtime; or what came first. */
  private async write(request: IDowntimeRequest, sent: ISentIncidentForm): Promise<Response> {
    const { form, view, downtime } = request;
    const { content, changeForms, pages, tells } = this.tools;
    const { message } = sent.values;
    const state = requireStateOf(runningStates, sent.values.state);
    try {
      const contentRequest = changeForms.readRequest(form, view.page, view.member);
      await content.downtimes.update(contentRequest, downtime.id, {
        ...{ state, message, isTellingWanted: await tells.resolveWanted(sent.values.isTelling) },
      });
      return pages.toRedirect(downtime, 'posted');
    } catch (error) {
      return this.showUnposted(error, request, sent);
    }
  }

  /** Shows an update that was not posted beside what the page has now. The text is there whatever the downtime has become. */
  private async showUnposted(
    error: unknown,
    { view, downtime }: IDowntimeRequest,
    { values, seen }: ISentIncidentForm,
  ): Promise<Response> {
    const { contents, pages, setbacks } = this.tools;
    const message = renderSetback(await setbacks.describe(error, view.member, true));
    const viewNow = await pages.refreshView(view);
    const present = await pages.requireDowntime(viewNow, downtime.id);
    if (!isRunning(present)) {
      const kept = contents.renderKeptText(values.message);
      const content = safeHtml`<div class="stack">${kept}${await contents.renderDowntime(viewNow, present)}</div>`;
      return pages.toDowntimeResponse(viewNow, present, { content, message, status: 409 });
    }
    const started = startUpdate(viewNow, present);
    const state = values.state === seen.state ? present.state : values.state;
    const kept = {
      ...{ ...started.values, message: values.message, state, isTelling: values.isTelling },
    };
    const form = { ...started, values: kept, isConflict: true };
    return this.toResponse(viewNow, present, form, { message, status: 409 });
  }

  private async toResponse(
    view: IDowntimeScreenView,
    downtime: IDowntime,
    state: IIncidentFormState,
    answer: Omit<IDowntimeAnswer, 'content'> = {},
  ): Promise<Response> {
    const content = await this.tools.contents.renderDowntime(view, downtime, state);
    return this.tools.pages.toDowntimeResponse(view, downtime, { ...answer, content });
  }
}
