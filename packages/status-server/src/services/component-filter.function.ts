import { componentWords } from '../constants/component-words.constant.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/** From how many components on a list has a filter. Fewer are seen at a glance. */
const componentsToFilter = 12;

/**
 * Draws the field that leaves only the components on a list whose name has a text in it. The script shows it and does the
 * work; without it the whole list is there, as before.
 *
 * @param count - how many components the list has.
 * @returns the field, for the start of an element with `data-filter-scope`; nothing for a short list.
 */
export function renderComponentFilter(count: number): SafeHtml | string {
  const { label, none } = componentWords.filter;
  return count <= componentsToFilter
    ? ''
    : safeHtml`<div class="list-filter" data-filter hidden><label class="sub-label" for="componentFilter">${label}</label><input class="input" type="search" id="componentFilter" autocomplete="off" spellcheck="false"><p class="hint" role="status" data-filter-none hidden>${none}</p></div>`;
}
