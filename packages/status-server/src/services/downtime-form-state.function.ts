import { newStatusIdPattern } from '@stainlex/status';

import { downtimeWords } from '../constants/downtime-words.constant.js';
import { incidentWords } from '../constants/incident-words.constant.js';
import type { IDowntimeCheck } from '../interfaces/i-downtime-check.js';
import type { IDowntimeFormState } from '../interfaces/i-downtime-form-state.js';
import type { ISentDowntimeForm } from '../interfaces/i-sent-downtime-form.js';
import { renderMessage } from './admin-message.function.js';
import type { SafeHtml } from './safe-html.function.js';
import { requireText } from './sent-form.function.js';

/**
 * Shows a sent form again that did nothing, nothing in it lost.
 *
 * @param form - the form as sent.
 * @param sent - what was read of it.
 * @param check - what to say about it.
 * @returns the form. It keeps the revision the person has seen, so that a change in between is still noticed.
 */
export function repeatDowntimeForm(
  form: FormData,
  { values, seen }: ISentDowntimeForm,
  check: IDowntimeCheck,
): Omit<IDowntimeFormState, 'downtime'> {
  const seenRevision = Number(requireText(form, 'seenRevision', /^\d{1,15}$/));
  return { values, seen, check, seenRevision, isConflict: false, isFresh: false };
}

/**
 * Reads the id of the change a held form was to make, for the form to send it again: when the answer to an earlier press was
 * lost on the way, the same downtime is not made twice.
 *
 * @param form - the form as sent.
 * @returns the id.
 */
export function readChangeId(form: FormData): string {
  return requireText(form, 'changeId', newStatusIdPattern);
}

/** @returns what stands above a form that was not done, because its fields and its button can be far down on a phone. */
export function renderHeldDowntime({ errors, reading, isTimeAsked }: IDowntimeCheck): SafeHtml {
  const isMarked = errors.size > 0 || reading.question !== null;
  return renderMessage({
    tone: errors.size > 0 ? 'bad' : 'ask',
    title: incidentWords.errors.title,
    text: isMarked ? incidentWords.errors.text : downtimeWords.confirm.above,
    isQuiet: isMarked || isTimeAsked,
  });
}
