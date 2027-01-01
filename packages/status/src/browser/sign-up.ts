import { judgeSignUp, type SignUpFailure } from './sign-up-outcome.js';

/** A server that takes longer counts as down. */
const giveUpAfter = 15_000;

/** The message for a sign-up that arrived, which the style shows while it is the page's target. */
const sentAnchor = '#check-mail';

/** Where the page goes back to when a later sign-up fails, so that the message of the first one is gone. */
const formAnchor = '#get-updates';

/** Whether a sign-up is under way, so that a second press sends nothing. */
let isSending = false;

/** Shows the message of a failure, or hides them all. */
function showFailure(form: HTMLFormElement, failure: SignUpFailure | null): void {
  for (const message of form.querySelectorAll<HTMLElement>('[data-status-sign-up-failure]')) {
    message.hidden = message.dataset.statusSignUpFailure !== failure;
  }
}

/**
 * Sends the form as a browser would, but for the header that asks for an answer without a page.
 *
 * @returns why it did not arrive; `null` when it did.
 */
async function sendForm(form: HTMLFormElement): Promise<SignUpFailure | null> {
  const fields = new URLSearchParams();
  new FormData(form).forEach((value, name) => {
    if (typeof value === 'string') fields.append(name, value);
  });
  try {
    const { headers, status } = await fetch(form.action, {
      method: 'POST',
      body: fields,
      headers: { Accept: 'application/json' },
      credentials: 'omit',
      signal: AbortSignal.timeout(giveUpAfter),
    });
    return judgeSignUp(status, headers.get('Retry-After'));
  } catch {
    return judgeSignUp(null, null);
  }
}

/** Sends a sign-up, and says on the page how it went. */
async function signUp(form: HTMLFormElement): Promise<void> {
  isSending = true;
  showFailure(form, null);
  const failure = await sendForm(form);
  isSending = false;
  if (failure === null) {
    form.reset();
    location.hash = sentAnchor;
    form.querySelector<HTMLElement>(sentAnchor)?.focus();
    return;
  }
  if (location.hash === sentAnchor) {
    location.hash = formAnchor;
  }
  showFailure(form, failure);
}

/**
 * Keeps the reader on the page when they sign up for emails (F50, design part 2 §10.1), so that the page can say what works
 * when the server for it is down. Without the script the browser sends the form by itself.
 */
export function watchSignUp(): void {
  document.addEventListener('submit', (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || !form.matches('[data-status-sign-up]')) {
      return;
    }
    event.preventDefault();
    if (!isSending) {
      void signUp(form);
    }
  });
}
