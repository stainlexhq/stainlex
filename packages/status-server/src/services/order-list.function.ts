import { componentWords } from '../constants/component-words.constant.js';
import type { IComponentScreenTools } from '../interfaces/i-component-screen-tools.js';
import type { IComponentScreenView } from '../interfaces/i-component-screen-view.js';
import type { IMovedRow } from '../interfaces/i-moved-row.js';
import type { IOrderedList } from '../interfaces/i-ordered-list.js';
import type { IOrderedRow } from '../interfaces/i-ordered-row.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { readList, requireText } from './sent-form.function.js';

const { order: words } = componentWords;

/** What a button of a row, or a row that was dragged, sends. */
const movePattern = /^(up|down|place):[a-z0-9]+$/;

/** How far each button moves a row. A dragged row is in its new place already. */
const steps: ReadonlyMap<string, number> = new Map([
  ['up', -1],
  ['down', 1],
]);

/** @returns whether a sent form moves a row. */
export function isOrderForm(form: FormData): boolean {
  return form.has('move');
}

/**
 * Reads which row a form moves.
 *
 * @param form - the form as sent.
 * @returns the row and the button; rejects with 400 when the form is not one of ours.
 */
export function readMove(form: FormData): IMovedRow {
  const [direction = '', id = ''] = requireText(form, 'move', movePattern).split(':');
  return { id, direction };
}

/**
 * Reads the order a form asks for.
 *
 * @param form - the form as sent, with the order the person was looking at.
 * @param move - what {@link readMove} read from it.
 * @returns the ids with the one of them moved; as they were when it is at the end already.
 */
export function readMovedOrder(form: FormData, { id, direction }: IMovedRow): readonly string[] {
  const ids = readList(form, 'order');
  const place = ids.indexOf(id);
  const newPlace = place + (steps.get(direction) ?? 0);
  if (place < 0 || newPlace < 0 || newPlace >= ids.length) {
    return ids;
  }
  return ids.toSpliced(place, 1).toSpliced(newPlace, 0, id);
}

/**
 * Draws one list to put in order (F50, SP-13): two buttons in each row, for a thumb and for a keyboard. With the script a
 * mouse can also drag a row.
 *
 * @param tools - draws the hidden fields.
 * @param view - who looks, and the page.
 * @param list - the list.
 * @param moved - the row that was moved last; the keyboard goes on from its button.
 * @returns the list; `null` when it has fewer than two rows.
 */
export function renderOrderList(
  { forms, changeForms }: Pick<IComponentScreenTools, 'forms' | 'changeForms'>,
  { page, member }: Pick<IComponentScreenView, 'page' | 'member'>,
  { path, title, fields, rows }: IOrderedList,
  moved: IMovedRow | null,
): SafeHtml | null {
  if (rows.length < 2) {
    return null;
  }
  const hiddenFields = changeForms.createFields(page, {
    ...fields,
    order: rows.map(({ id }) => id).join(' '),
  });
  return safeHtml`<form class="panel" method="post" action="${path}" autocomplete="off" data-order>
<div class="panel-header"><h2 class="panel-title">${title}</h2></div>
${forms.renderToken(member)}${forms.renderHiddenFields(hiddenFields)}
<ul class="rows">${rows.map((row, place) => renderRow(row, [place, rows.length], moved))}</ul>
</form>
`;
}

function renderRow(
  { id, name, note }: IOrderedRow,
  [place, count]: readonly [number, number],
  moved: IMovedRow | null,
): SafeHtml {
  const isFirst = place === 0;
  const isLast = place === count - 1;
  const isMoved = moved?.id === id;
  // A button that can do nothing cannot have the keyboard either, so at an end the other one gets it.
  const isDownNext = isFirst || (moved?.direction === 'down' && !isLast);
  const noteLine = note === '' ? '' : safeHtml`<p>${note}</p>`;
  const describedBy = `place-${id}`;
  const renderButton = (direction: string, label: string, isAtEnd: boolean): SafeHtml => {
    const hasFocus = isMoved && isDownNext === (direction === 'down');
    return safeHtml`<button class="button button-secondary" name="move" value="${direction}:${id}" aria-describedby="${describedBy}"${isAtEnd ? ' disabled' : ''}${hasFocus ? ' autofocus' : ''}>${label}<span class="hidden-text">: ${name}</span></button>`;
  };
  return safeHtml`<li class="row-wide" data-row="${id}"><div><span class="row-title">${name}</span>${noteLine}<span class="hidden-text" id="${describedBy}">${words.place(place + 1, count)}</span></div><div class="actions">${renderButton('up', words.up, isFirst)}${renderButton('down', words.down, isLast)}</div></li>
`;
}
