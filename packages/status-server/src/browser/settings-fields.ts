/**
 * Says at once that a file is too large, which without the script the server says after the whole of it was sent (F50,
 * task 1753). The words are the server's.
 *
 * @param field - a field for a file.
 */
function checkFileSize(field: HTMLInputElement): void {
  const { maxBytes, tooLarge = '' } = field.dataset;
  const size = field.files?.[0]?.size ?? 0;
  field.setCustomValidity(size > Number(maxBytes) ? tooLarge : '');
  field.reportValidity();
}

/**
 * Shows the colour picker, and keeps it in step with the field beside it. Only the field is sent, because a picker cannot be
 * empty.
 *
 * @param picker - the picker.
 */
function joinColourPicker(picker: HTMLInputElement): void {
  const field = document.querySelector<HTMLInputElement>(`#${picker.dataset.colourOf ?? ''}`);
  if (field === null) {
    return;
  }
  picker.hidden = false;
  picker.addEventListener('input', () => {
    field.value = picker.value;
  });
  field.addEventListener('input', () => {
    if (/^#[\da-f]{6}$/i.test(field.value.trim())) {
      picker.value = field.value.trim();
    }
  });
}

/** Makes the fields of the settings quicker to fill in. Each works without it. */
export function helpSettingsFields(): void {
  document.querySelectorAll<HTMLInputElement>('input[data-max-bytes]').forEach((field) => {
    field.addEventListener('change', () => checkFileSize(field));
  });
  document.querySelectorAll<HTMLInputElement>('input[data-colour-of]').forEach(joinColourPicker);
}
