import { tellWords } from './tell-words.js';
import type { ITellAudience } from '../interfaces/i-tell-audience.js';
import type { ITellOffer } from '../interfaces/i-tell-offer.js';
import { countPeople, describeWill } from './tell-text.js';

/** The beginning of the name of a component's list in the form of an incident. */
const partPrefix = 'part-';

/** @returns who follows what, as the form carries it; `null` when nobody can be told. */
export function readAudience(form: HTMLFormElement): ITellAudience | null {
  const text = form.querySelector<HTMLElement>('template[data-audience]')?.dataset.audience;
  return text === undefined ? null : (JSON.parse(text) as ITellAudience);
}

/**
 * Puts the sentence that says who will be told into a form, only when it changed: a screen reader reads out every change.
 *
 * @param form - the form.
 * @param sentence - the sentence.
 */
export function showSentence(form: HTMLFormElement, sentence: string): void {
  const place = form.querySelector('[data-people]');
  if (place !== null && place.textContent !== ` ${sentence}`) place.textContent = ` ${sentence}`;
}

/** @returns the ids of the components that an update is about: those the incident has, and those with a status now. */
function listConcernedIds(form: HTMLFormElement): string[] {
  const seen = form.querySelector<HTMLInputElement>('input[name="seenParts"]')?.value ?? '';
  const seenIds = seen.split(' ').flatMap((part) => part.split(':')[0] ?? []);
  const chosenIds = [...form.querySelectorAll<HTMLSelectElement>('select[data-part]')]
    .filter(({ value }) => value !== '')
    .map(({ name }) => name.slice(partPrefix.length));
  return [...new Set([...seenIds, ...chosenIds])].filter((id) => id !== '');
}

/** @returns the sentence for a count. */
function describe(count: number | null, isOpenEnded: boolean): string {
  const offer: ITellOffer = { count };
  return count === null ? tellWords.uncounted : describeWill(offer, { isOpenEnded });
}

/**
 * Keeps the number of people in step with the components somebody chooses for an incident (F50, look guide §8.2).
 *
 * @param form - the form. Without a script the number is that of the components there were when it was drawn.
 */
export function enableIncidentTelling(form: HTMLFormElement): void {
  const audience = readAudience(form);
  if (audience === null || form.dataset.downtime !== undefined) return;
  form.addEventListener('input', () => {
    const ids = listConcernedIds(form);
    const isOpenEnded = ids.length === 0 && form.querySelector('select[data-part]') !== null;
    showSentence(form, describe(countPeople(audience, ids), isOpenEnded));
  });
}
