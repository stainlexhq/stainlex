import { pageWords } from '../constants/page-words.constant.js';

/** The last word of a name that says already that this is a status page. */
const statusWord = /\s+status(?:\s+page)?$/i;

/**
 * @param name - the page's name as the team typed it: `Larkmoor` or `Larkmoor status`.
 * @returns the name of the page, `Larkmoor status`.
 */
export function toPageTitle(name: string): string {
  return statusWord.test(name) ? name : pageWords.shell.pageName(name);
}

/**
 * @param name - the page's name as the team typed it.
 * @returns the name of what the page is about, `Larkmoor`.
 */
export function toServiceName(name: string): string {
  return name.replace(statusWord, '');
}
