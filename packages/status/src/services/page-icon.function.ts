import type { PageIconName } from '../constants/page-icons.constant.js';
import type { PageState } from '../interfaces/i-page-state.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/**
 * Draws an icon of the page's sprite, which the shell puts at its top.
 *
 * @param name - the icon.
 * @returns the icon, hidden from screen readers, because the word beside it says the same. Its size is in the markup too,
 * so that a page without styles is not full of drawings.
 */
export function renderPageIcon(name: PageIconName): SafeHtml {
  // The chevron of something folded away is smaller, and turns when it is opened.
  const ownClass = name === 'chevron' ? ' icon-chevron' : '';
  return safeHtml`<svg class="icon${ownClass}" width="16" height="16" aria-hidden="true"><use href="#icon-${name}"/></svg>`;
}

/**
 * Draws a state: its mark and its word, never one without the other (F50 look §2).
 *
 * @param state - which mark and colour.
 * @param word - the word.
 * @param attributes - attributes for the page's script; none for a state that it leaves alone.
 * @returns the state.
 */
export function renderPageState(
  state: PageState,
  word: string,
  attributes: SafeHtml | string = '',
): SafeHtml {
  return safeHtml`<span class="state state-${state}"${attributes}>${renderPageIcon(state)}${word}</span>`;
}
