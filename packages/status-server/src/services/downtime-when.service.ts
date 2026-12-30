import {
  describeOverlap,
  downtimeLengths,
  type IDowntimeWindowReading,
  type PageTimeService,
} from '@stainlex/status';

import { downtimeWords } from '../constants/downtime-words.constant.js';
import type { IDowntimeCheck } from '../interfaces/i-downtime-check.js';
import type { IDowntimeFormState } from '../interfaces/i-downtime-form-state.js';
import type { IDowntimeScreenView } from '../interfaces/i-downtime-screen-view.js';
import { renderIcon } from './admin-icon.function.js';
import { renderAsk } from './downtime-ask.function.js';
import type { IncidentFormService } from './incident-form.service.js';
import { describeZone, renderZoneChoice } from './person-zone.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { fields: labels, change: changeWords } = downtimeWords;

/** Draws the part of the form of a downtime that says when it is (F50, look guide §8.1; design part 2 §8.1, point 4). */
export class DowntimeWhenService {
  /**
   * @param fields - draws typed dates and times.
   * @param pageTime - writes days and times.
   */
  constructor(
    private readonly fields: IncidentFormService,
    private readonly pageTime: PageTimeService,
  ) {}

  /**
   * Draws the fields, what was understood of them, and what is to be said about it.
   *
   * @param view - the page, and the person's zone.
   * @param state - the form.
   * @param isBegun - whether the downtime has begun, so that only its length can change.
   * @returns the part of the form.
   */
  renderWhen(view: IDowntimeScreenView, state: IDowntimeFormState, isBegun: boolean): SafeHtml {
    const { reading } = state.check;
    const zoneText = describeZone(view.zone);
    const typed = isBegun
      ? safeHtml`<div class="field-row field-row-two">${this.renderLength(state)}</div>${this.renderFieldError('length', state)}<p class="hint">${changeWords.begun}</p>`
      : safeHtml`${renderZoneChoice(view.zone)}<div class="field-row">${this.renderTyped('startDate', labels.date, state)}${this.renderTyped('startTime', labels.time, state)}${this.renderLength(state)}</div>
${['startDate', 'startTime', 'length'].map((name) => this.renderFieldError(name, state))}`;
    return safeHtml`<fieldset class="form-section"><legend class="hidden-text">${labels.when} ${zoneText}</legend>
<div><p class="label" aria-hidden="true">${labels.when}<span class="muted">${zoneText}</span></p>
${typed}
<p class="hint" data-read-back aria-live="polite">${reading.readBack}</p></div>
${isBegun ? '' : this.renderRemarks(view, state)}</fieldset>`;
  }

  private renderTyped(
    name: 'startDate' | 'startTime',
    label: string,
    { values, check }: IDowntimeFormState,
  ): SafeHtml {
    return this.fields.renderTimeField(name, label, values[name], findError(name, check));
  }

  /** @returns the list of lengths. One that is not on it, such as after "+30 min", joins it. */
  private renderLength({ values: { length }, check }: IDowntimeFormState): SafeHtml {
    const isListed = downtimeLengths.has(length) || length === '';
    const lengths = [...(isListed ? [] : [length]), ...downtimeLengths.keys()];
    const options = lengths.map(
      (one) => safeHtml`<option value="${one}"${one === length ? ' selected' : ''}>${one}</option>`,
    );
    const invalid =
      findError('length', check) === undefined
        ? ''
        : safeHtml` aria-describedby="length-error" aria-invalid="true" autofocus`;
    return safeHtml`<div><label class="sub-label" for="length">${labels.length}</label><select class="input" id="length" name="length"${invalid}>${options}</select></div>`;
  }

  /** @returns the error under a field, or an empty one for the script to fill in. */
  private renderFieldError(name: string, { check }: IDowntimeFormState): SafeHtml {
    const error = findError(name, check);
    return error === undefined
      ? safeHtml`<div data-error="${name}" hidden>${this.fields.renderError(name, ' ')}</div>`
      : safeHtml`<div data-error="${name}">${this.fields.renderError(name, error)}</div>`;
  }

  /** @returns the questions and remarks about the window. */
  private renderRemarks(
    view: IDowntimeScreenView,
    { check, values }: IDowntimeFormState,
  ): SafeHtml {
    const { question, skipped, window } = check.reading;
    const overlaps = check.overlaps.map(({ name, componentIds, ...other }) => {
      const names = view.components
        .filter(({ id }) => componentIds.includes(id))
        .map((component) => component.name);
      const startMs = window === null ? 0 : Date.parse(window.start.moment);
      const { zoneId } = view.zone;
      const text = describeOverlap(
        this.pageTime,
        { ...other, names },
        { startMs, zoneId, nowMs: view.nowMs },
      );
      return safeHtml`<p><b>${name}</b> ${text}</p>`;
    });
    return safeHtml`${question === null ? '' : this.fields.renderQuestion('start', question.text, question.days)}
${renderAsk('skipped', skipped?.title ?? '', skipped?.text ?? '')}${this.renderRepeated(check.reading, values.which)}<div class="message message-ask" data-ask="overlaps" role="status"${overlaps.length === 0 ? ' hidden' : ''}>${renderIcon('degraded')}<div class="message-body" data-overlaps>${overlaps}</div></div>`;
  }

  /** @returns the choice between the two of a start that happens twice. */
  private renderRepeated({ repeated }: IDowntimeWindowReading, which: string): SafeHtml {
    const renderChoice = (value: string, isChosen: boolean, text: string): SafeHtml =>
      safeHtml`<label class="choice"><input type="radio" name="which" value="${value}"${isChosen ? ' checked' : ''}><span data-which="${value}">${text}</span></label>`;
    const isSecond = which === 'second';
    return safeHtml`<div class="message message-ask" data-ask="repeated" role="status"${repeated === null ? ' hidden' : ''}>${renderIcon('degraded')}<fieldset class="message-body"><legend><b data-ask-title>${repeated?.question ?? ''}</b></legend><div>${renderChoice('first', !isSecond, repeated?.first ?? '')}${renderChoice('second', isSecond, repeated?.second ?? '')}</div></fieldset></div>`;
  }
}

/** @returns what is wrong with a field; of a date with two readings that it has two. */
function findError(name: string, { errors, reading }: IDowntimeCheck): string | undefined {
  return name === 'startDate' && reading.question !== null
    ? reading.question.fieldText
    : errors.get(name);
}
