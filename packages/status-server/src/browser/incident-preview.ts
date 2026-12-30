import {
  type ComponentStatus,
  drawMarkdown,
  IncidentImpact,
  LocalTimeService,
  resolveIncidentState,
  TypedWindowOutcome,
  TypedWindowService,
  WindowReadBackService,
} from '@stainlex/status/preview';

import type { ITypedTime } from '../interfaces/i-typed-time.js';
import { formatDayAndClock } from './format-day-and-clock.js';
import { IncidentTimeReader } from './incident-time-reader.js';

/** The browser's own clock: the form is about the person's now. The server decides with its own. */
const clock = { now: (): Date => new Date() };
const times = new IncidentTimeReader(
  new TypedWindowService(clock, new LocalTimeService(clock)),
  new WindowReadBackService(),
);

/** A component of the incident, as the form has it now. */
interface IChosenPart {
  /** Its name. */
  name: string;
  /** Its place on the page. */
  place: number;
  /** Its status. */
  status: ComponentStatus;
  /** The mark of its status. */
  mark: string;
  /** The word for its status. */
  label: string;
}

/** @returns the text of a field of the form; empty when it has no such field. */
function readField(fields: FormData, name: string): string {
  const value = fields.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

/** @returns the components with a status, in the page's order. */
function listParts(form: HTMLFormElement): IChosenPart[] {
  const lists = [...form.querySelectorAll<HTMLSelectElement>('select[data-part]')];
  const parts = lists.flatMap(({ dataset, selectedOptions: [option] }) =>
    option === undefined || option.value === ''
      ? []
      : [
          {
            name: dataset.part ?? '',
            place: Number(dataset.place),
            status: option.value as ComponentStatus,
            mark: option.dataset.state ?? '',
            label: option.text,
          },
        ],
  );
  return parts.sort((one, other) => one.place - other.place);
}

/** @returns a mark with its word, copied from the ones the server drew. */
function copyMark(mark: string, label: string): Node[] {
  const template = document.querySelector<HTMLTemplateElement>(`template[data-mark="${mark}"]`);
  const state = template?.content.firstElementChild?.cloneNode(true);
  state?.appendChild(document.createTextNode(label));
  return state === undefined ? [] : [state];
}

/** @returns a new element with a text. */
function createElement(tag: string, text: string, className = ''): HTMLElement {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = className;
  return element;
}

/** Shows the state of the incident, by the mark of its worst component. */
function fillState(slot: HTMLElement, form: HTMLFormElement, parts: readonly IChosenPart[]): void {
  const isOver = form.querySelector('[name="isOver"]:checked') !== null;
  const chosen = form.querySelector('[name="state"]:checked')?.nextElementSibling?.textContent;
  const openMark = resolveIncidentState({ components: parts, impact: IncidentImpact.none });
  const mark = isOver ? 'ok' : openMark;
  slot.replaceChildren(...copyMark(mark, (isOver ? slot.dataset.over : chosen) ?? ''));
}

/** Shows the title, or what stands there while there is none. */
function fillName(slot: HTMLElement, name: string): void {
  slot.classList.toggle('placeholder', name === '');
  slot.textContent = name === '' ? (slot.dataset.empty ?? '') : name;
}

/** @returns a typed time of the form. */
function readTime(fields: FormData, prefix: string): ITypedTime {
  return {
    dateText: readField(fields, `${prefix}Date`),
    timeText: readField(fields, `${prefix}Time`),
  };
}

/** Says below the fields what was understood. The server then need not ask. */
function showReadBack(form: HTMLFormElement, readBack: string): void {
  const element = form.querySelector('[data-read-back]');
  // Written only when it changed, since a screen reader reads out every change.
  if (element !== null && element.textContent !== readBack) {
    element.textContent = readBack;
  }
  form.querySelector('input[name="readBack"]')?.setAttribute('value', readBack);
}

/**
 * Reads the typed times as the server will.
 *
 * @returns the start as readers will see it, in the page's time; empty while none can be read.
 */
function readStart(form: HTMLFormElement, fields: FormData): string {
  const { zone = '', pageZone = '' } = form.dataset;
  const [start, end] = [readTime(fields, 'start'), readTime(fields, 'end')];
  const reading = times.read({ isOver: fields.has('isOver'), start, end }, zone);
  if (
    reading.outcome === TypedWindowOutcome.question ||
    reading.outcome === TypedWindowOutcome.problem
  ) {
    showReadBack(form, '');
    return '';
  }
  showReadBack(form, times.describe(reading, pageZone));
  const { moment } = reading.outcome === TypedWindowOutcome.moment ? reading.at : reading.start;
  return formatDayAndClock(Date.parse(moment), Date.now(), pageZone);
}

/** Shows the start in the page's time, or now while none is typed that can be read. */
function fillStart(slot: HTMLElement, start: string): void {
  const words = start === '' ? (slot.dataset.now ?? '') : start;
  slot.textContent = (slot.dataset.pattern ?? '').replaceAll('*', () => words);
}

/** Shows the message as the page draws it, or what stands there while there is none. */
function fillMessage(slot: HTMLElement, message: string): void {
  if (message === '') {
    slot.replaceChildren(createElement('p', slot.dataset.empty ?? '', 'placeholder'));
  } else {
    // The page's own renderer: whatever the text holds, nothing in its markup can run.
    slot.innerHTML = drawMarkdown(message, 3);
  }
}

/** Shows the components with their statuses. */
function fillParts(slot: HTMLElement, parts: readonly IChosenPart[]): void {
  slot.hidden = parts.length === 0;
  slot.replaceChildren(
    ...parts.map(({ name, mark, label }) => {
      const row = createElement('div', '', 'preview-parts');
      row.append(createElement('b', name), ...copyMark(mark, label));
      return row;
    }),
  );
}

/**
 * Keeps "Readers will see" in step with a form about an incident (F50, look guide §6, `.preview`).
 *
 * @param form - the form. Its screen has one preview, inside it or beside it, with a named slot for each thing it shows.
 */
export function enableIncidentPreview(form: HTMLFormElement): void {
  form.addEventListener('input', () => {
    const fields = new FormData(form);
    const parts = listParts(form);
    // Downtime is a window, which its own script reads. The reading of one moment must not take its place.
    const hasStart =
      form.dataset.downtime === undefined && form.querySelector('[data-read-back]') !== null;
    const start = hasStart ? readStart(form, fields) : '';
    const fillers = new Map<string | undefined, (slot: HTMLElement) => void>([
      ['state', (slot): void => fillState(slot, form, parts)],
      ['name', (slot): void => fillName(slot, readField(fields, 'name'))],
      ['started', (slot): void => fillStart(slot, start)],
      ['message', (slot): void => fillMessage(slot, readField(fields, 'message'))],
      ['parts', (slot): void => fillParts(slot, parts)],
    ]);
    for (const slot of document.querySelectorAll<HTMLElement>('[data-preview] [data-slot]')) {
      fillers.get(slot.dataset.slot)?.(slot);
    }
  });
}
