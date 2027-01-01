import type { IDowntime, IDowntimeChange } from '@stainlex/status';

import { downtimeWords } from '../constants/downtime-words.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IDowntimeAnswer } from '../interfaces/i-downtime-answer.js';
import type { IDowntimeCheck } from '../interfaces/i-downtime-check.js';
import type { IDowntimeFormState } from '../interfaces/i-downtime-form-state.js';
import type { IDowntimeRequest } from '../interfaces/i-downtime-request.js';
import type { IDowntimeScreenTools } from '../interfaces/i-downtime-screen-tools.js';
import type { IDowntimeScreenView } from '../interfaces/i-downtime-screen-view.js';
import type { IDowntimeValues } from '../interfaces/i-downtime-values.js';
import type { ISentDowntimeForm } from '../interfaces/i-sent-downtime-form.js';
import { isEnded, isRunning, toDowntimePath } from './downtime-facts.function.js';
import {
  readChangeId,
  renderHeldDowntime,
  repeatDowntimeForm,
} from './downtime-form-state.function.js';
import {
  isStartChanged,
  readDowntimeForm,
  rebaseDowntimeValues,
  toDowntimeValues,
} from './downtime-values.function.js';
import { renderSetback } from './incident-form-state.function.js';
import { safeHtml } from './safe-html.function.js';

/** Changes the title, the window, the components, the text or the end of a downtime (F50, SP-52, SP-53). */
export class DowntimeChangeService {
  /** @param tools - what the downtime screens work with. */
  constructor(private readonly tools: IDowntimeScreenTools) {}

  /**
   * Shows the form.
   *
   * @param view - who asks, and the page.
   * @param downtime - the downtime.
   * @returns the screen.
   * @throws {RequestRefusedException} 404 for one that is over: nothing about it can change.
   */
  async show(view: IDowntimeScreenView, downtime: IDowntime): Promise<Response> {
    if (isEnded(downtime)) {
      throw new RequestRefusedException(404);
    }
    const values = this.toPresentValues(view, downtime);
    const state = await this.describe(view, downtime, values, values);
    return this.toResponse(view, downtime, { ...state, isFresh: true });
  }

  /**
   * Saves a change; or shows the form again with what is wrong, asked or changed meanwhile. A form in which nothing was
   * changed writes nothing.
   *
   * @param request - the form and the downtime.
   * @returns the answer.
   */
  async save(request: IDowntimeRequest): Promise<Response> {
    const { form, view, downtime } = request;
    const { pages, checks, content, changeForms } = this.tools;
    const sent = readDowntimeForm(form, view.components);
    const check = await checks.checkForm(view, sent, downtime);
    // Over meanwhile: the write says so, and what is asked does not matter any more.
    if (check.isHeld && !isEnded(downtime)) {
      const state = {
        ...(await this.describe(view, downtime, sent.values, sent.seen)),
        ...repeatDowntimeForm(form, sent, check),
        changeId: readChangeId(form),
      };
      const message = renderHeldDowntime(check);
      return this.toResponse(view, downtime, state, { message, status: 422 });
    }
    try {
      const change = await this.addTelling(toChange(downtime, sent, check), sent);
      if (Object.keys(change).length > 0) {
        const contentRequest = changeForms.readRequest(form, view.page, view.member);
        await content.downtimes.change(contentRequest, downtime.id, change);
      }
      return pages.toRedirect(downtime, 'saved');
    } catch (error) {
      return this.showUnsaved(error, request, sent, check);
    }
  }

  /** @returns the change with whether people are told: of a new message, or of a component that joins. */
  private async addTelling(
    change: IDowntimeChange,
    { values }: ISentDowntimeForm,
  ): Promise<IDowntimeChange> {
    if (change.message === undefined && change.componentIds === undefined) return change;
    const isTellingWanted = await this.tools.tells.resolveWanted(values.isTelling !== '');
    return isTellingWanted === undefined ? change : { ...change, isTellingWanted };
  }

  /** Shows the form again: with the field that has to change, or with both versions after somebody else came first. */
  private async showUnsaved(
    error: unknown,
    { form, view, downtime }: IDowntimeRequest,
    sent: ISentDowntimeForm,
    check: IDowntimeCheck,
  ): Promise<Response> {
    const { pages, contents, setbacks } = this.tools;
    const setback = await setbacks.describe(error, view.member, true);
    const message = renderSetback(setback);
    const viewNow = await pages.refreshView(view);
    const present = await pages.requireDowntime(viewNow, downtime.id);
    if (isEnded(present)) {
      const kept = contents.renderKeptText(sent.values.message);
      const facts = contents.renderFacts(viewNow, present);
      const content = safeHtml`<div class="stack">${kept}${facts}</div>`;
      return pages.toDowntimeResponse(viewNow, present, { content, message, status: 409 });
    }
    if (setback.errors.size > 0) {
      const state = repeatDowntimeForm(form, sent, { ...check, errors: setback.errors });
      return this.toResponse(viewNow, present, state, { message, status: 422 });
    }
    return this.toResponse(viewNow, present, await this.rebase(viewNow, present, sent), {
      ...{ message, status: 409 },
    });
  }

  /** @returns the form with the person's own changes over what the page has now, which stands beside it. */
  private async rebase(
    view: IDowntimeScreenView,
    present: IDowntime,
    sent: ISentDowntimeForm,
  ): Promise<Omit<IDowntimeFormState, 'downtime'>> {
    const seen = this.toPresentValues(view, present);
    const state = await this.describe(view, present, rebaseDowntimeValues(sent, seen), seen);
    return { ...state, isConflict: true, aside: this.tools.contents.renderFacts(view, present) };
  }

  /** @returns the form with some values, over what is on the page. */
  private async describe(
    view: IDowntimeScreenView,
    downtime: IDowntime,
    values: IDowntimeValues,
    seen: IDowntimeValues,
  ): Promise<Omit<IDowntimeFormState, 'downtime'>> {
    const check = await this.tools.checks.describeValues(view, values, downtime);
    const { revision: seenRevision } = view.page;
    // Nothing that a preview could show changes once it runs, but for the title.
    const aside = this.tools.contents.renderFacts(view, downtime);
    return {
      ...{ values, seen, check, seenRevision, isConflict: false, isFresh: false },
      ...(isRunning(downtime) ? { aside } : {}),
    };
  }

  /** @returns what the fields hold at first: what is on the page, in the person's time. */
  private toPresentValues(view: IDowntimeScreenView, downtime: IDowntime): IDowntimeValues {
    const { scheduledFor, scheduledUntil } = downtime;
    const { zoneId } = view.zone;
    const window = this.tools.windows.toTypedWindow(scheduledFor, scheduledUntil, zoneId);
    return toDowntimeValues(downtime, view.components, window);
  }

  private async toResponse(
    view: IDowntimeScreenView,
    downtime: IDowntime,
    state: Omit<IDowntimeFormState, 'downtime'>,
    { message, status }: Partial<IDowntimeAnswer> = {},
  ): Promise<Response> {
    const form = await this.tools.forms.renderForm(view, { ...state, downtime });
    const screen = {
      title: downtimeWords.change.title(downtime.name),
      back: { path: toDowntimePath(downtime), label: downtime.name },
      actions: null,
      content: safeHtml`${message ?? ''}${form}`,
    };
    return this.tools.pages.toResponse(view, screen, status);
  }
}

/** @returns what the person changed. The end follows the start; the length alone counts from the start on record. */
function toChange(
  downtime: IDowntime,
  { values, seen }: ISentDowntimeForm,
  check: IDowntimeCheck,
): IDowntimeChange {
  const isMessageChanged = values.message !== seen.message && values.message !== '';
  return {
    ...toWindowChange(downtime, { values, seen }, check),
    ...(values.name === seen.name ? {} : { name: values.name }),
    ...(values.parts === seen.parts ? {} : { componentIds: values.parts.split(' ') }),
    ...(isMessageChanged ? { message: values.message } : {}),
    ...toSwitchChange({ values, seen }),
  };
}

/** @returns what the person changed of what happens by itself. */
function toSwitchChange({
  values,
  seen,
}: Pick<ISentDowntimeForm, 'values' | 'seen'>): IDowntimeChange {
  const isOn = (name: keyof IDowntimeValues): boolean => values[name] !== '';
  return {
    ...(values.isStarting === seen.isStarting ? {} : { isStartAutomatic: isOn('isStarting') }),
    ...(values.isEnding === seen.isEnding ? {} : { isEndAutomatic: isOn('isEnding') }),
    ...(values.isReleasing === seen.isReleasing
      ? {}
      : { isReleasingComponents: isOn('isReleasing') }),
    ...(values.isReminding === seen.isReminding ? {} : { isReminding: isOn('isReminding') }),
    ...(values.isTellingStart === seen.isTellingStart
      ? {}
      : { isTellingStart: isOn('isTellingStart') }),
    ...(values.isTellingEnd === seen.isTellingEnd ? {} : { isTellingEnd: isOn('isTellingEnd') }),
  };
}

/** @returns the new window; nothing when the person left it as it was. */
function toWindowChange(
  { scheduledFor }: IDowntime,
  sent: Pick<ISentDowntimeForm, 'values' | 'seen'>,
  { reading: { window } }: IDowntimeCheck,
): Pick<IDowntimeChange, 'scheduledFor' | 'scheduledUntil'> {
  if (window === null) {
    return {};
  }
  const [startMs, endMs] = [Date.parse(window.start.moment), Date.parse(window.end.moment)];
  if (isStartChanged(sent)) {
    return { scheduledFor: startMs, scheduledUntil: endMs };
  }
  return sent.values.length === sent.seen.length
    ? {}
    : { scheduledUntil: scheduledFor + endMs - startMs };
}
