import { deleteDraft, readDraft, saveDraft, useBrowserStore } from './draft-store.js';

/** @returns whether a part of a form holds one text, and is not a box to tick. */
function isTextField(
  field: Element,
): field is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement {
  return /^(?:INPUT|TEXTAREA|SELECT)$/.test(field.tagName);
}

/** Puts the kept values back. A box that is not in the draft was not ticked. */
function fillForm(form: HTMLFormElement, fields: ReadonlyArray<[string, string]>): void {
  for (const field of form.elements) {
    if (field instanceof HTMLInputElement && /^(?:checkbox|radio)$/.test(field.type)) {
      field.checked = fields.some(([name, value]) => name === field.name && value === field.value);
    } else if (isTextField(field)) {
      field.value = fields.find(([name]) => name === field.name)?.[1] ?? field.value;
    }
  }
}

/** Says that an earlier text is back, with the way to begin anew. */
function showNote(name: string): void {
  const note = document.querySelector<HTMLElement>('[data-draft-note]');
  note?.toggleAttribute('hidden', false);
  note?.querySelector('[data-draft-clear]')?.addEventListener('click', () => {
    useBrowserStore((store) => deleteDraft(store, name));
    location.reload();
  });
}

/**
 * Forgets the draft of a form that was sent and did its work. The address forgets the deed too, so that loading the screen
 * again later does not take a newer draft away.
 */
export function forgetSentDrafts(): void {
  for (const done of document.querySelectorAll<HTMLElement>('[data-draft-done]')) {
    useBrowserStore((store) => deleteDraft(store, done.dataset.draftDone ?? ''));
    history.replaceState(null, '', location.pathname);
  }
}

/**
 * Puts back what was typed into a form before, when the signal was lost or the page was closed (F50, design part 2 §8.1).
 *
 * @param form - the form, with the name of its draft. One that comes back from the server has its values already.
 * @returns whether there was something.
 */
export function restoreDraft(form: HTMLFormElement): boolean {
  const { draft: name = '', draftFresh } = form.dataset;
  const draft =
    draftFresh === undefined
      ? null
      : useBrowserStore((store) => readDraft(store, name, Date.now()));
  if (draft === null) {
    return false;
  }
  fillForm(form, draft);
  showNote(name);
  return true;
}

/** Keeps what is typed into a form from now on. Call it last, so that what other scripts fill in is kept too. */
export function keepDraft(form: HTMLFormElement): void {
  form.addEventListener('input', () => {
    const fields = [...new FormData(form)].flatMap(([name, value]): Array<[string, string]> =>
      typeof value === 'string' ? [[name, value]] : [],
    );
    useBrowserStore((store) => saveDraft(store, form.dataset.draft ?? '', fields, Date.now()));
  });
}
