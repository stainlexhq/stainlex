import { describePassedStart, PageTimeService } from '@stainlex/status';

import { downtimeWords } from '../constants/downtime-words.constant.js';
import type { IDowntimeFormState } from '../interfaces/i-downtime-form-state.js';
import type { IDowntimeTold } from '../interfaces/i-downtime-telling.js';
import type { IDowntimeScreenView } from '../interfaces/i-downtime-screen-view.js';
import { renderAsk } from './downtime-ask.function.js';
import { toWillName } from '../browser/will-name.js';
import { toDowntimePath } from './downtime-facts.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const pageTime = new PageTimeService();
const { add, change, confirm, passed } = downtimeWords;

/** @returns what the button says. */
function chooseButtonLabel({ downtime, check, isConflict }: IDowntimeFormState): string {
  if (downtime === null) {
    return check.isTimeAsked ? confirm.schedule : add.schedule;
  }
  if (check.isTimeAsked) {
    return confirm.save;
  }
  return isConflict ? change.saveAnyway : change.save;
}

/** @returns the question whether new downtime that starts in the past is running, with its two answers. */
function renderPassed({ nowMs }: IDowntimeScreenView, { check }: IDowntimeFormState): SafeHtml {
  const { window } = check.reading;
  const title =
    window !== null && check.isPerhapsRunning ? describePassedStart(pageTime, window, nowMs) : '';
  const answers = safeHtml`<div class="actions"><button class="button" name="isRunning" value="yes">${passed.start}</button><a class="button button-secondary" href="#startTime">${passed.change}</a></div>`;
  return renderAsk('passed', title, passed.text, answers);
}

/** @returns what will happen to new downtime. All four texts are there, for the script to show the one that fits. */
function renderWill({ values: { isStarting, isEnding } }: IDowntimeFormState): SafeHtml {
  const chosen = toWillName(isStarting !== '', isEnding !== '');
  const texts = Object.entries(add.will).map(
    ([name, text]) =>
      safeHtml`<span data-will="${name}"${name === chosen ? '' : ' hidden'}>${text}</span>`,
  );
  return safeHtml`${texts}`;
}

/** @returns the button, with the way out beside it in a form that changes downtime. */
function renderButtons(state: IDowntimeFormState): SafeHtml {
  const { check, downtime, isConflict } = state;
  const button = safeHtml`<button class="button" data-plan${check.isTimeAsked ? ' autofocus' : ''}${check.isPerhapsRunning ? ' hidden' : ''}>${chooseButtonLabel(state)}</button>`;
  const wayOut = isConflict ? change.leaveMineOut : change.keepAsItIs;
  return downtime === null
    ? button
    : safeHtml`<div class="actions"><a class="button button-quiet" href="${toDowntimePath(downtime)}">${wayOut}</a>${button}</div>`;
}

/**
 * Draws the end of the form: what will happen and the button; or the question that comes first (F50, look guide §8.2).
 *
 * @param view - the page, and now.
 * @param state - the form.
 * @param told - who is told when.
 * @returns the end of the form.
 */
export function renderDowntimeEnd(
  view: IDowntimeScreenView,
  state: IDowntimeFormState,
  { sentence }: IDowntimeTold,
): SafeHtml {
  const { check, downtime } = state;
  const isNew = downtime === null;
  const asked = check.isTimeAsked
    ? renderAsk('time', confirm.title(check.reading.readBack), confirm.text)
    : '';
  return safeHtml`<div class="form-send">${asked}<p data-plan${check.isPerhapsRunning ? ' hidden' : ''}>${isNew ? renderWill(state) : change.will}<span data-people aria-live="polite">${sentence === '' ? '' : ` ${sentence}`}</span></p>${renderButtons(state)}${isNew ? renderPassed(view, state) : ''}</div>`;
}
