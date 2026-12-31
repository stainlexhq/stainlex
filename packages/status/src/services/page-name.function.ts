import { pageWords } from '../constants/page-words.constant.js';

/**
 * Removes the last word of a text.
 *
 * @remarks
 * One pattern over the whole name, with `\s+` at its start, would try a long run of white space again from each of its places
 * (CodeQL `js/polynomial-redos`).
 *
 * @param text - the text.
 * @param word - the word, in lower case. The text may have it in any case.
 * @returns what is before the word and the white space in front of it; `null` when the text does not end so.
 */
function dropLastWord(text: string, word: string): string | null {
  const end = text.length - word.length;
  if (end <= 0 || text.slice(end).toLowerCase() !== word) return null;
  const before = text.slice(0, end);
  const rest = before.trimEnd();
  return rest === before ? null : rest;
}

/**
 * @param name - the page's name as the team typed it: `Larkmoor` or `Larkmoor status`.
 * @returns the name of the page, `Larkmoor status`.
 */
export function toPageTitle(name: string): string {
  return toServiceName(name) === name ? pageWords.shell.pageName(name) : name;
}

/**
 * @param name - the page's name as the team typed it.
 * @returns the name of what the page is about, `Larkmoor`.
 */
export function toServiceName(name: string): string {
  return dropLastWord(dropLastWord(name, 'page') ?? name, 'status') ?? name;
}
