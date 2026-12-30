import {
  ChangeRefusal,
  ChangeRefusedException,
  type IIncidentFields,
  type IIncidentUpdate,
  type IIncidentUpdateEdit,
  IncidentImpact,
} from '@stainlex/status';

import { incidentWords } from '../constants/incident-words.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IIncidentCorrection } from '../interfaces/i-incident-correction.js';
import type { IIncidentFormState } from '../interfaces/i-incident-form-state.js';
import type { IIncidentRequest } from '../interfaces/i-incident-request.js';
import type { IIncidentScreenTools } from '../interfaces/i-incident-screen-tools.js';
import type { IIncidentTimesReading } from '../interfaces/i-incident-times-reading.js';
import type { IIncidentValues } from '../interfaces/i-incident-values.js';
import type { ISentIncidentForm } from '../interfaces/i-sent-incident-form.js';
import type { IncidentCorrectionFormService } from './incident-correction-form.service.js';
import { isPublicIncident, toIncidentPath } from './incident-facts.function.js';
import {
  isFormHeld,
  rebaseCorrection,
  renderHeldMessage,
  renderSetback,
  repeatForm,
  startForm,
} from './incident-form-state.function.js';
import { toTypedTime } from './incident-time.function.js';
import {
  checkMessage,
  checkName,
  readIncidentForm,
  toIncidentValues,
} from './incident-values.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { readOptionalText } from './sent-form.function.js';

/** Corrects what is on the page already: an update, or the name, the start and the impact (F50, SP-33, SP-37). */
export class IncidentCorrectionService {
  /**
   * @param tools - what the screens of the incidents work with.
   * @param correctionForms - draws the form.
   */
  constructor(
    private readonly tools: IIncidentScreenTools,
    private readonly correctionForms: IncidentCorrectionFormService,
  ) {}

  /**
   * Shows the form for the incident itself, or for one of its updates.
   *
   * @param request - who asks, and the incident.
   * @param updateId - the update; `null` for the incident itself.
   * @returns the screen.
   * @throws {RequestRefusedException} 404 when readers see no such thing.
   */
  show(request: Omit<IIncidentRequest, 'form'>, updateId: string | null): Promise<Response> {
    const correction = this.describe(request, updateId);
    return this.toResponse(correction, startForm(correction.view, toPresentValues(correction)));
  }

  /**
   * Saves a correction; or shows the form again with what is wrong, asked or changed. A form in which nothing was changed
   * writes nothing.
   *
   * @param request - the form and the incident.
   * @returns the answer.
   */
  async save(request: IIncidentRequest): Promise<Response> {
    const { form, incident } = request;
    const correction = this.describe(request, readOptionalText(form, 'updateId'));
    const sent = readIncidentForm(form);
    if (form.has('isPreview')) {
      return this.toResponse(correction, repeatForm(form, sent));
    }
    const reading = this.check(sent, correction);
    if (isFormHeld(reading)) {
      const state = repeatForm(form, sent, reading);
      return this.toResponse(correction, state, renderHeldMessage(reading), 422);
    }
    try {
      await this.write(correction, form, sent, reading);
    } catch (error) {
      return this.showUnsaved(error, request, sent);
    }
    return this.tools.pages.toRedirect(toIncidentPath(incident), 'saved');
  }

  /** @returns what is to be corrected. */
  private describe(
    { view, incident }: Omit<IIncidentRequest, 'form'>,
    updateId: string | null,
  ): IIncidentCorrection {
    const isPublic = isPublicIncident(incident);
    if (updateId === null && isPublic) {
      return { view, incident, update: null };
    }
    const update = incident.updates.find((one) => one.isPublic && one.id === updateId);
    if (update === undefined || !isPublic) {
      throw new RequestRefusedException(404);
    }
    return { view, incident, update };
  }

  /** @returns the typed time, and everything that is wrong or asked. */
  private check(
    sent: ISentIncidentForm,
    { view, update }: IIncidentCorrection,
  ): IIncidentTimesReading {
    const reading = this.tools.times.readTimes(sent, view);
    const texts = update === null ? checkName(sent.values) : checkMessage(sent.values);
    const errors = new Map([...texts, ...reading.errors]);
    return { ...reading, errors, isTimeAsked: reading.isTimeAsked && errors.size === 0 };
  }

  /** Writes what differs from what is there, and nothing when nothing does. */
  private async write(
    { view, incident, update }: IIncidentCorrection,
    form: FormData,
    sent: ISentIncidentForm,
    { startedAt }: IIncidentTimesReading,
  ): Promise<void> {
    const { incidents } = this.tools.content;
    const request = this.tools.changeForms.readRequest(form, view.page, view.member);
    if (update === null) {
      const fields = listChangedFields(sent, startedAt);
      if (Object.keys(fields).length > 0) {
        await incidents.change(request, incident.id, fields);
      }
      return;
    }
    const { message, isTelling } = sent.values;
    const edit: Partial<IIncidentUpdateEdit> = {
      ...(message === update.body ? {} : { message }),
      ...(startedAt === undefined ? {} : { displayAt: startedAt }),
      ...((isTelling ?? update.isTellingWanted) === update.isTellingWanted
        ? {}
        : { isTellingWanted: isTelling }),
    };
    if (Object.keys(edit).length > 0) {
      await incidents.editUpdate(request, incident.id, update.id, edit);
    }
  }

  /** Shows the form again: with the field that has to change, or over what somebody else made of it meanwhile. */
  private async showUnsaved(
    error: unknown,
    { form, view: viewBefore, incident }: IIncidentRequest,
    sent: ISentIncidentForm,
  ): Promise<Response> {
    const { pages, setbacks } = this.tools;
    const setback = await setbacks.describe(error, viewBefore.member, true);
    const view = await pages.refreshView(viewBefore);
    const incidentNow = await pages.requireIncident(view, incident.id);
    const updateId = readOptionalText(form, 'updateId');
    const correction = this.describe({ view, incident: incidentNow }, updateId);
    if (setback.errors.size > 0) {
      const errors = isOutOfOrder(error, correction.update)
        ? new Map([['startTime', incidentWords.errors.outOfOrder]])
        : setback.errors;
      const notes = { errors, question: null, readBack: sent.readBack, isTimeAsked: false };
      const state = repeatForm(form, sent, notes);
      return this.toResponse(correction, state, renderHeldMessage(notes), 422);
    }
    const state = rebaseCorrection(view, toPresentValues(correction), sent, error);
    return this.toResponse(correction, state, renderSetback(setback), 409);
  }

  private async toResponse(
    correction: IIncidentCorrection,
    state: IIncidentFormState,
    message: SafeHtml | string = '',
    status = 200,
  ): Promise<Response> {
    const { view, incident } = correction;
    const panel = await this.correctionForms.renderForm(correction, state);
    const content = await this.tools.contents.renderBeside(view, incident, panel);
    return this.tools.pages.toIncidentResponse(view, incident, {
      content: safeHtml`${message}${content}`,
      status,
    });
  }
}

/** @returns what the fields of a correction hold at first: what is on the page. */
function toPresentValues({ view, incident, update }: IIncidentCorrection): IIncidentValues {
  const { zoneId } = view.zone;
  const values = toIncidentValues(incident, zoneId);
  return update === null
    ? values
    : {
        ...{ ...values, message: update.body, isTelling: update.isTellingWanted },
        start: toTypedTime(update.displayAt, zoneId),
      };
}

/** @returns the fields of the incident itself that the person changed. */
function listChangedFields(
  { values, seen }: ISentIncidentForm,
  startedAt: number | undefined,
): Partial<IIncidentFields> {
  const impact = Object.values(IncidentImpact).find((one) => String(one) === values.impact);
  return {
    ...(values.name === seen.name ? {} : { name: values.name }),
    ...(values.impact === seen.impact ? {} : { impactOverride: impact ?? null }),
    ...(startedAt === undefined ? {} : { startedAt }),
  };
}

/** @returns whether an update was given a time before or after one of its neighbours. */
function isOutOfOrder(error: unknown, update: IIncidentUpdate | null): boolean {
  return (
    update !== null &&
    error instanceof ChangeRefusedException &&
    error.refusal === ChangeRefusal.timeOutOfOrder
  );
}
