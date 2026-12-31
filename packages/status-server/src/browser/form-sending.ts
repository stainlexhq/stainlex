/** What stands beside the button of a form that the keyboard can send, by the keys of the computer. */
const keyHintWords = {
  apple: 'You can also press ⌘ and Enter.',
  others: 'You can also press Ctrl and Enter.',
};

/** What sends a form in earnest: neither the way out nor a button that only shows something. */
const sendingButtons = '.form-send button:not(.button-quiet, [type="button"], [formnovalidate])';

/**
 * Finds the button that the keyboard presses for a person who is still in a field.
 *
 * @param form - the form.
 * @returns its filled button, or its only one; `null` when a person has to choose between several.
 */
function findSendingButton(form: HTMLFormElement): HTMLButtonElement | null {
  const buttons = [...form.querySelectorAll<HTMLButtonElement>(sendingButtons)].filter((button) =>
    button.checkVisibility(),
  );
  const filled = buttons.filter((button) => !button.classList.contains('button-secondary'));
  const [button, ...others] = filled.length > 0 ? filled : buttons;
  return button === undefined || others.length > 0 ? null : button;
}

/** @returns whether the keys are Ctrl or Cmd with Enter. In a text of several lines Enter alone makes a new line. */
function isSendingKey({ key, ctrlKey, metaKey, repeat }: KeyboardEvent): boolean {
  return key === 'Enter' && (ctrlKey || metaKey) && !repeat;
}

/** Presses the button of the form that the person is in. */
function sendByKey(event: KeyboardEvent): void {
  const form = event.target instanceof Element ? event.target.closest('form') : null;
  if (form === null || !isSendingKey(event)) {
    return;
  }
  const button = findSendingButton(form);
  if (button !== null) {
    event.preventDefault();
    form.requestSubmit(button);
  }
}

/** Says so beside the button of each form with such a text, so that nobody is surprised by it. */
function showKeyHints(): void {
  const isApple = /Mac|iPhone|iPad/.test(navigator.userAgent);
  for (const form of document.querySelectorAll('form:has(textarea):has(.form-send)')) {
    const hint = document.createElement('span');
    hint.className = 'key-hint';
    hint.textContent = ` ${isApple ? keyHintWords.apple : keyHintWords.others}`;
    form.querySelector('.form-send > p, .form-send-text > p')?.append(hint);
  }
}

/**
 * Marks the pressed button until the answer comes. A form that is sent twice counts once, so it need not be locked. After a
 * download the screen stays, and nothing would take the mark away.
 */
function markBusy({ defaultPrevented, submitter, target }: SubmitEvent): void {
  const isDownload = target instanceof HTMLFormElement && 'download' in target.dataset;
  if (!defaultPrevented && !isDownload) {
    submitter?.setAttribute('aria-busy', 'true');
  }
}

/** Lets the keyboard send a form from inside its fields, and shows that a pressed button is at work. */
export function helpSending(): void {
  document.addEventListener('keydown', sendByKey);
  document.addEventListener('submit', markBusy);
  // A page that comes back by the browser's Back button is as it was left.
  addEventListener('pageshow', () => {
    document.querySelectorAll('[aria-busy]').forEach((button) => {
      button.removeAttribute('aria-busy');
    });
  });
  showKeyHints();
}
