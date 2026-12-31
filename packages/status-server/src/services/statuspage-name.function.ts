import { statuspageLogo } from '../constants/statuspage-logo.constant.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const productName = 'Statuspage';

/**
 * Draws words that name Statuspage as the place a page comes from, with its mark before the name (F50, task 1808). The name always stands
 * beside the mark, so a screen reader needs only the name.
 *
 * @param text - the words. Of several mentions the last one gets the mark, since a page can have the name in its own.
 * @returns the words with the mark.
 */
export function renderStatuspageName(text: string): SafeHtml {
  const start = text.lastIndexOf(productName);
  const rest = text.slice(start + productName.length);
  return safeHtml`${text.slice(0, start)}<span class="statuspage-name">${statuspageLogo}${productName}</span>${rest}`;
}
