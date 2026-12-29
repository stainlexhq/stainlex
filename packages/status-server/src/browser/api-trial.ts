import type { ITrialCall } from '../interfaces/i-trial-call.js';
import { buildTrialRequest } from './api-trial-request.js';

/** What "Try it" says by itself (F50, D264). */
const words = {
  sending: 'Sending…',
  failed: 'The call did not get through. Look at your connection and try again.',
};

/** @returns JSON with a line for each value, for a person to read; any other text as it is. */
function layOutAnswer(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

/** Says what became of the call, and shows the answer under it if there is one. */
function showOutcome(panel: HTMLElement, sentence: string, text: string | null): void {
  const status = panel.querySelector('[data-trial-status]');
  const answer = panel.querySelector<HTMLElement>('[data-trial-answer]');
  const output = answer?.querySelector('pre');
  if (!status || !answer || !output) {
    return;
  }
  status.textContent = sentence;
  // As text and never as markup: a name in it can be anybody's.
  output.textContent = text;
  answer.hidden = text === null;
}

/** @returns the call that is chosen. Only the reading ones of the document are in the list. */
function readChosenCall(list: HTMLSelectElement): ITrialCall {
  const { path = '', parameters = '' } = list.selectedOptions[0]?.dataset ?? {};
  return { path, parameters: parameters.split(' ').filter((name) => name !== '') };
}

/** @returns what the person filled in, by the name of the parameter. */
function readValues(parameters: readonly HTMLElement[]): ReadonlyMap<string, string> {
  return new Map(
    parameters.map((field) => [
      field.dataset.trialParameter ?? '',
      field.querySelector('input')?.value.trim() ?? '',
    ]),
  );
}

/** Sends a request and shows the status, the time it took and the answer. */
async function sendTrial(
  panel: HTMLElement,
  address: string,
  request: RequestInit,
  signal: AbortSignal,
): Promise<void> {
  showOutcome(panel, words.sending, null);
  const startedAt = performance.now();
  try {
    const response = await fetch(address, { ...request, signal });
    const text = await response.text();
    const tookMs = Math.round(performance.now() - startedAt);
    const status = `${String(response.status)} ${response.statusText}`.trim();
    showOutcome(panel, `${status}, ${String(tookMs)} ms`, layOutAnswer(text));
  } catch {
    if (!signal.aborted) {
      showOutcome(panel, words.failed, null);
    }
  }
}

/**
 * Lets a person try the reading calls with a key that they paste. The key is in its field and nowhere else: it is read when a
 * call is sent, and the field and the answer are emptied when the page is left.
 *
 * @param panel - the panel "Try it".
 */
export function enableApiTrial(panel: HTMLElement): void {
  const keyField = panel.querySelector<HTMLInputElement>('.key-input');
  const list = panel.querySelector('select');
  if (keyField === null || list === null) {
    return;
  }
  const parameters = [...panel.querySelectorAll<HTMLElement>('[data-trial-parameter]')];
  let sending = new AbortController();
  const showParameters = (): void => {
    const { parameters: names } = readChosenCall(list);
    for (const field of parameters) {
      field.hidden = !names.includes(field.dataset.trialParameter ?? '');
    }
  };
  const send = (): void => {
    sending.abort();
    sending = new AbortController();
    const built = buildTrialRequest(
      readChosenCall(list),
      readValues(parameters),
      keyField.value.trim(),
    );
    if (typeof built === 'string') {
      showOutcome(panel, built, null);
    } else {
      void sendTrial(panel, built.address, built.request, sending.signal);
    }
  };
  panel.querySelector('[data-trial-off]')?.toggleAttribute('hidden', true);
  panel.querySelector('[data-trial-on]')?.toggleAttribute('hidden', false);
  showParameters();
  list.addEventListener('change', showParameters);
  panel.querySelector('[data-trial-send]')?.addEventListener('click', send);
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
      send();
    }
  });
  addEventListener('pagehide', () => {
    sending.abort();
    keyField.value = '';
    showOutcome(panel, '', null);
  });
}
