/** What finds a component that somebody has ticked, or given a status. */
const chosenSelector = "input:checked, select[data-part] option:checked:not([value=''])";

/** @returns the elements of a list that can be left out, each with the text it is found by. */
function listItems(scope: Element): Array<[HTMLElement, string]> {
  const items = [...scope.querySelectorAll<HTMLElement>('[data-filter-item]')];
  return items.map((item) => [item, (item.dataset.filterItem ?? '').toLocaleLowerCase()]);
}

/** Leaves only what has the text in its name. A group without any left goes too, and what is folded away opens. */
function filterList(
  scope: Element,
  items: ReadonlyArray<[HTMLElement, string]>,
  text: string,
): void {
  const wanted = text.trim().toLocaleLowerCase();
  for (const [item, name] of items) {
    item.hidden = !name.includes(wanted);
  }
  for (const group of scope.querySelectorAll<HTMLElement>('[data-filter-group]')) {
    group.hidden =
      wanted !== '' && group.querySelector('[data-filter-item]:not([hidden])') === null;
  }
  for (const fold of scope.querySelectorAll('details:has([data-filter-item])')) {
    // What was chosen in it stays in sight afterwards.
    const isChosen = fold.querySelector(chosenSelector) !== null;
    fold.toggleAttribute('open', wanted !== '' || isChosen);
  }
  const isNoneLeft = items.every(([item]) => item.hidden);
  scope.querySelector('[data-filter-none]')?.toggleAttribute('hidden', !isNoneLeft);
}

/**
 * Shows the field that filters a long list, and filters while somebody types.
 *
 * @param filter - the field with its label, inside the element whose items it filters.
 */
export function enableListFilter(filter: HTMLElement): void {
  const scope = filter.closest('[data-filter-scope]');
  const field = filter.querySelector('input');
  if (scope === null || field === null) {
    return;
  }
  const items = listItems(scope);
  filter.hidden = false;
  field.addEventListener('input', () => {
    filterList(scope, items, field.value);
  });
  field.addEventListener('keydown', (event) => {
    // It stands in the form of the list, which is not to be sent by it.
    if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
    }
  });
}
