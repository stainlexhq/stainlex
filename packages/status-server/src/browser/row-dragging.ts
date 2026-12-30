/** @returns the rows of an ordered list, as they stand now. */
function listRows(form: HTMLFormElement): HTMLElement[] {
  return [...form.querySelectorAll<HTMLElement>('[data-row]')];
}

/** Puts the dragged row beside the one under the pointer: before it in its upper half, after it in its lower one. */
function placeRow(form: HTMLFormElement, dragged: HTMLElement, event: DragEvent): void {
  const row = event.target instanceof Element ? event.target.closest('[data-row]') : null;
  if (row === null || row === dragged || !form.contains(row)) {
    return;
  }
  const { top, height } = row.getBoundingClientRect();
  row[event.clientY > top + height / 2 ? 'after' : 'before'](dragged);
}

/** Sends the order the rows stand in, as the press of a button of the row would. */
function sendOrder(form: HTMLFormElement, dragged: HTMLElement): void {
  const order = form.elements.namedItem('order');
  if (order instanceof HTMLInputElement) {
    order.value = listRows(form)
      .map((row) => row.dataset.row ?? '')
      .join(' ');
  }
  const move = document.createElement('input');
  move.type = 'hidden';
  move.name = 'move';
  move.value = `place:${dragged.dataset.row ?? ''}`;
  form.append(move);
  form.requestSubmit();
}

/**
 * Lets a mouse drag the rows of an ordered list (F50, SP-13). A thumb and a keyboard have the buttons.
 *
 * @param form - the form around the list, with the ids of its rows in the field `order`.
 */
export function enableDragging(form: HTMLFormElement): void {
  let dragged: HTMLElement | null = null;
  let rowsBefore: HTMLElement[] = [];
  let isDropped = false;
  listRows(form).forEach((row) => {
    row.draggable = true;
  });
  form.addEventListener('dragstart', (event) => {
    dragged = event.target instanceof HTMLElement ? event.target.closest('[data-row]') : null;
    rowsBefore = listRows(form);
    isDropped = false;
    event.dataTransfer?.setData('text/plain', '');
  });
  form.addEventListener('dragover', (event) => {
    if (dragged !== null) {
      event.preventDefault();
      placeRow(form, dragged, event);
    }
  });
  form.addEventListener('drop', (event) => {
    event.preventDefault();
    isDropped = true;
  });
  form.addEventListener('dragend', () => {
    if (dragged === null) {
      return;
    }
    const isMoved = listRows(form).some((row, place) => row !== rowsBefore[place]);
    if (isDropped && isMoved) {
      sendOrder(form, dragged);
    } else {
      // Let go outside the list, or stopped with Escape: the rows go back.
      dragged.parentElement?.append(...rowsBefore);
    }
    dragged = null;
  });
}
