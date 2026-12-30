/**
 * Puts the ready text of Resolved in the message of an update while Resolved is chosen and nothing is typed (F50, look guide
 * §6). It is real text in the field: the person changes it or writes another. Choosing another state takes it away again,
 * but only while it is as it came. A text that was typed is never touched. The server fills an empty message the same way
 * when the form is sent without this script.
 *
 * @param form - the form of an update. Its `data-resolved-text` holds the ready text, which the server wrote.
 */
export function enableResolvedText(form: HTMLFormElement): void {
  const text = form.dataset.resolvedText ?? '';
  const message = form.querySelector<HTMLTextAreaElement>('textarea[name="message"]');
  if (message === null || text === '') {
    return;
  }
  form.addEventListener('input', ({ target }) => {
    if (!(target instanceof HTMLInputElement) || target.name !== 'state' || !target.checked) {
      return;
    }
    if (target.value === 'resolved' && message.value === '') {
      message.value = text;
    } else if (target.value !== 'resolved' && message.value === text) {
      message.value = '';
    }
  });
}
