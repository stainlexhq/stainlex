import { safeHtml, type SafeHtml } from './safe-html.function.js';

/**
 * The attribute of what is true only while somebody confirms the page, such as the state of another status page. The page's
 * script hides it once the page is out of date (F50, hub design H5).
 */
export const whileCurrent = safeHtml` data-status-when="current"`;

/** The attribute of what the script shows in its place. It is hidden until then, so without a script it never shows. */
export const onceOld = safeHtml` data-status-when="old" hidden`;

/**
 * Draws words that hold only while somebody confirms the page.
 *
 * @param current - the words.
 * @param old - what is said instead once nobody does; `null` for nothing.
 * @returns both, the second one hidden.
 */
export function renderWhileCurrent(
  current: SafeHtml | string,
  old: SafeHtml | string | null,
): SafeHtml {
  const instead = old === null ? '' : safeHtml`<span${onceOld}>${old}</span>`;
  return safeHtml`<span${whileCurrent}>${current}</span>${instead}`;
}
