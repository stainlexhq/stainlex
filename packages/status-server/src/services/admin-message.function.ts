import type { AdminIconName } from '../constants/admin-icons.constant.js';
import type { IAdminMessage } from '../interfaces/i-admin-message.js';
import { renderIcon } from './admin-icon.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/** The class and the mark of each tone (F50, look guide §6). */
const tones: Record<IAdminMessage['tone'], readonly [string, AdminIconName]> = {
  done: ['message', 'ok'],
  ask: ['message message-ask', 'degraded'],
  bad: ['message message-bad', 'major'],
};

/**
 * Draws a message above the content of a screen. It has the focus, so that a screen reader reads it first and the Tab key
 * goes on from there; the browser gives it to the first element of the page that asks for it.
 *
 * @param message - what to say.
 * @returns the message.
 */
export function renderMessage({ tone, title, text, isQuiet = false }: IAdminMessage): SafeHtml {
  const [className, icon] = tones[tone];
  const focus = isQuiet ? '' : safeHtml` tabindex="-1" autofocus`;
  return safeHtml`<div class="${className}" role="${tone === 'done' ? 'status' : 'alert'}"${focus}>${renderIcon(icon)}<div class="message-body"><p><b>${title}</b> ${text}</p></div></div>
`;
}
