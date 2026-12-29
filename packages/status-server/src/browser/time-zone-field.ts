/**
 * Finds the reader's time zone in a list. Chrome calls some places by an old name, such as `Asia/Calcutta`, and gives a new
 * name back as the old one.
 *
 * @returns the value of its option; empty when the list has none.
 */
function findOwnZone(list: HTMLSelectElement): string {
  const own = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  const names = [...list.options].map(({ value }) => value).filter((value) => value !== '');
  const isOwn = (timeZone: string): boolean => {
    try {
      return new Intl.DateTimeFormat('en', { timeZone }).resolvedOptions().timeZone === own;
    } catch {
      // The server may know a place that this browser does not.
      return false;
    }
  };
  return names.includes(own) ? own : (names.find(isOwn) ?? '');
}

/**
 * Chooses the browser's own time zone where none is chosen yet, and folds the list away under a line that names it (F50,
 * task 1749). Without the script the list is open, and the person chooses.
 */
export function helpTimeZoneField(): void {
  const field = document.querySelector<HTMLDetailsElement>('details[data-time-zone]');
  const list = field?.querySelector('select');
  const chosenName = field?.querySelector('[data-chosen]');
  if (!field || !list || !chosenName) {
    return;
  }
  const showChosen = (): void => {
    chosenName.textContent = list.value === '' ? '' : `: ${list.selectedOptions[0]?.text ?? ''}`;
  };
  if (list.value === '') {
    list.value = findOwnZone(list);
    field.open = list.value === '';
  }
  showChosen();
  list.addEventListener('change', showChosen);
}
