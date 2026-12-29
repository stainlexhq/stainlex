import {
  type ComponentStatus,
  drawMarkdown,
  IncidentImpact,
  resolveIncidentState,
} from '@stainlex/status/preview';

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

/** Shows the start as it was typed; the server says later how it was read. */
function fillStart(slot: HTMLElement, typed: readonly string[]): void {
  const start = typed.filter((text) => text !== '').join(', ');
  const words = start === '' ? (slot.dataset.now ?? '') : start;
  slot.textContent = (slot.dataset.pattern ?? '').replace('*', () => words);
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
    const fillers = new Map<string | undefined, (slot: HTMLElement) => void>([
      ['state', (slot): void => fillState(slot, form, parts)],
      ['name', (slot): void => fillName(slot, readField(fields, 'name'))],
      [
        'started',
        (slot): void =>
          fillStart(slot, [readField(fields, 'startDate'), readField(fields, 'startTime')]),
      ],
      ['message', (slot): void => fillMessage(slot, readField(fields, 'message'))],
      ['parts', (slot): void => fillParts(slot, parts)],
    ]);
    for (const slot of document.querySelectorAll<HTMLElement>('[data-preview] [data-slot]')) {
      fillers.get(slot.dataset.slot)?.(slot);
    }
  });
}
