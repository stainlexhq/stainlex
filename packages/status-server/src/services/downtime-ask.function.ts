import { renderIcon } from './admin-icon.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/**
 * Draws a question or a remark inside the form of a downtime (F50, look guide §6, `.message-ask`). It is in the form also
 * while there is nothing to say, so that the script can fill it in.
 *
 * @param name - what it is about.
 * @param title - the question; empty for a hidden one.
 * @param text - the rest.
 * @param buttons - the answers.
 * @returns the block.
 */
export function renderAsk(
  name: string,
  title: string,
  text: string,
  buttons: SafeHtml | string = '',
): SafeHtml {
  return safeHtml`<div class="message message-ask" data-ask="${name}" role="status"${title === '' ? ' hidden' : ''}>${renderIcon('degraded')}<div class="message-body"><p><b data-ask-title>${title}</b> <span data-ask-text>${text}</span></p>${buttons}</div></div>
`;
}
