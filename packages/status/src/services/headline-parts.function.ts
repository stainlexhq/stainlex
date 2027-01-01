import { pageWords } from '../constants/page-words.constant.js';
import type { INamedState } from '../interfaces/i-named-state.js';
import type { IPageFact } from '../interfaces/i-page-fact.js';
import type { IPageHeadline } from '../interfaces/i-page-headline.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/** How many parts the line under the headline names. */
const namedParts = 3;

/**
 * Names the first parts with their states.
 *
 * @param parts - the parts, the worst first.
 * @returns one sentence for each of the first three, the last of which says how many more there are.
 */
export function listStates(parts: readonly INamedState[]): SafeHtml[] {
  const named = parts.slice(0, namedParts);
  return named.map(({ name, inSentence }, index) => {
    const isLast = index === named.length - 1;
    const more =
      isLast && parts.length > named.length
        ? pageWords.headline.andMore(parts.length - named.length)
        : '';
    return safeHtml`<b>${name}</b>: ${inSentence}${more}.`;
  });
}

/**
 * @param sentences - the sentences; `null` for one that has nothing to say.
 * @returns them as one line; `null` when there are none.
 */
export function joinSentences(sentences: ReadonlyArray<SafeHtml | string | null>): SafeHtml | null {
  const [first, ...rest] = sentences.filter((sentence) => sentence !== null);
  if (first === undefined) return null;
  return safeHtml`${first}${rest.map((sentence) => safeHtml` ${sentence}`)}`;
}

/**
 * @param label - what the fact says.
 * @param value - a time or a day.
 * @returns the fact.
 */
export function toFigure(label: string, value: string): IPageFact {
  return { label, value, isFigure: true };
}

/**
 * @param headline - the headline in its three pieces.
 * @returns it as plain text, for the browser's tab and for `/api/v2`.
 */
export function toHeadlineText({
  after,
  before,
  highlighted,
}: Pick<IPageHeadline, 'after' | 'before' | 'highlighted'>): string {
  return `${before}${highlighted}${after}`;
}
