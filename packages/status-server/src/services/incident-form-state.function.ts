import { EditedMeanwhileException, type IIncident } from '@stainlex/status';

import { incidentWords } from '../constants/incident-words.constant.js';
import type { IIncidentFormNotes } from '../interfaces/i-incident-form-notes.js';
import type { IIncidentFormState } from '../interfaces/i-incident-form-state.js';
import type { IIncidentScreenView } from '../interfaces/i-incident-screen-view.js';
import type { IIncidentSetback } from '../interfaces/i-incident-setback.js';
import type { IIncidentValues } from '../interfaces/i-incident-values.js';
import type { ISentIncidentForm } from '../interfaces/i-sent-incident-form.js';
import { renderMessage } from './admin-message.function.js';
import { isSameTypedTime, rebaseValues, toIncidentValues } from './incident-values.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { requireText } from './sent-form.function.js';

const { errors: errorWords, confirm } = incidentWords;

/** What a form says that nobody has sent yet. */
const noNotes: IIncidentFormNotes = {
  errors: new Map(),
  question: null,
  readBack: '',
  isTimeAsked: false,
};

/**
 * Begins a form.
 *
 * @param view - the page as the form shows it.
 * @param seen - what the page has now.
 * @param values - what the fields hold, where that is something else already.
 * @returns the form.
 */
export function startForm(
  { page }: IIncidentScreenView,
  seen: IIncidentValues,
  values = seen,
): IIncidentFormState {
  return { values, seen, notes: noNotes, seenRevision: page.revision, isConflict: false };
}

/**
 * Shows a sent form again, nothing in it lost.
 *
 * @param form - the form as sent.
 * @param sent - what was read of it.
 * @param notes - what to say about it; nothing when the person only asked for the preview.
 * @returns the form. It keeps the revision the person has seen, so that a change in between is still noticed.
 */
export function repeatForm(
  form: FormData,
  { values, seen, readBack }: ISentIncidentForm,
  notes: IIncidentFormNotes = { ...noNotes, readBack },
): IIncidentFormState {
  const seenRevision = Number(requireText(form, 'seenRevision', /^\d{1,15}$/));
  return { values, seen, notes, seenRevision, isConflict: false };
}

/**
 * Shows a form again after somebody else came first: the person's own changes, over what the page has now.
 *
 * @param view - the page as it is now.
 * @param incident - the incident as it is now.
 * @param sent - the form.
 * @returns the form.
 */
export function rebaseForm(
  view: IIncidentScreenView,
  incident: IIncident,
  sent: ISentIncidentForm,
): IIncidentFormState {
  const seen = toIncidentValues(incident, view.zone.zoneId);
  const notes = { ...noNotes, readBack: sent.readBack };
  return { ...startForm(view, seen, rebaseValues(sent, seen)), notes, isConflict: true };
}

/**
 * Shows a correction again after somebody else came first. The text of an update is compared with the texts that were
 * replaced meanwhile: one the person left alone gives way to the newer one.
 *
 * @param view - the page as it is now.
 * @param present - what the fields would hold now.
 * @param sent - the form.
 * @param error - what the write threw.
 * @returns the form.
 */
export function rebaseCorrection(
  view: IIncidentScreenView,
  present: IIncidentValues,
  sent: ISentIncidentForm,
  error: unknown,
): IIncidentFormState {
  const changes = error instanceof EditedMeanwhileException ? error.changesMeanwhile : [];
  const isTextLeftAlone = changes
    .flatMap(({ replacedTexts }) => replacedTexts)
    .some(({ name, text }) => name === 'message' && text === sent.values.message);
  const isTimeLeftAlone = isSameTypedTime(sent.values.start, sent.seen.start);
  const values = {
    ...rebaseValues(sent, present),
    message: isTextLeftAlone ? present.message : sent.values.message,
    start: isTimeLeftAlone ? present.start : sent.values.start,
  };
  const notes = { ...noNotes, readBack: sent.readBack };
  return { ...startForm(view, present, values), notes, isConflict: true };
}

/** @returns whether a form cannot be done as it is: something is wrong with it, or the person is asked something. */
export function isFormHeld({ errors, question, isTimeAsked }: IIncidentFormNotes): boolean {
  return errors.size > 0 || question !== null || isTimeAsked;
}

/**
 * @returns what stands above a form that was not done, because its fields and its button can be far down on a phone. The
 *   focus is on what has to be looked at: the first field with an error, or the button.
 */
export function renderHeldMessage({ errors, question }: IIncidentFormNotes): SafeHtml {
  const { title, text } = errorWords;
  const isAsked = errors.size === 0 && question === null;
  return isAsked
    ? renderMessage({ tone: 'ask', title, text: confirm.above, isQuiet: true })
    : renderMessage({ tone: errors.size === 0 ? 'ask' : 'bad', title, text, isQuiet: true });
}

/** @returns why a change was not made. */
export function renderSetback({ title, text }: IIncidentSetback): SafeHtml {
  return renderMessage({ tone: 'ask', title, text });
}

/**
 * Says what was done last.
 *
 * @param request - the request, whose address names it.
 * @param told - who is told of it; empty when there is nothing to say of that.
 * @returns the message; nothing for an address somebody made up.
 */
export function renderDone(request: Request, told = ''): SafeHtml {
  const done = new URL(request.url).searchParams.get('done') ?? '';
  const words = new Map<string, readonly [string, string]>(Object.entries(incidentWords.done));
  const [title, text] = words.get(done) ?? [];
  return title === undefined || text === undefined
    ? safeHtml``
    : renderMessage({ tone: 'done', title, text: [text, told].join(' ').trim() });
}
