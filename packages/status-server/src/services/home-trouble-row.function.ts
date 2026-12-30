import { safeHtml, type SafeHtml } from './safe-html.function.js';

/**
 * Draws one thing that is wrong, for Home (F50, design part 2 §9.1).
 *
 * @param title - what it is about.
 * @param text - what is wrong with it.
 * @param state - its mark and its word.
 * @returns the row.
 */
export function renderTroubleRow(title: SafeHtml, text: string, state: SafeHtml): SafeHtml {
  return safeHtml`<li class="row-long"><div>${title}<p>${text}</p></div>${state}</li>
`;
}
