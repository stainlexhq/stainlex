import type { AdminIconName } from '../constants/admin-icons.constant.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/**
 * Draws an icon beside a word. The shell puts its drawing at the top of the page.
 *
 * @param name - the icon.
 * @returns the icon, hidden from screen readers, because the word beside it says the same.
 */
export function renderIcon(name: AdminIconName): SafeHtml {
  const ownClass = name === 'chevron' ? ' icon-chevron' : '';
  return safeHtml`<svg class="icon${ownClass}" aria-hidden="true"><use href="#icon-${name}"/></svg>`;
}
