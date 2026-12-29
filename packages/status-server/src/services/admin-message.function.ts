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
 * Draws a message above the content of a screen.
 *
 * @param message - what to say.
 * @returns the message.
 */
export function renderMessage({ tone, title, text }: IAdminMessage): SafeHtml {
  const [className, icon] = tones[tone];
  return safeHtml`<div class="${className}" role="${tone === 'done' ? 'status' : 'alert'}">${renderIcon(icon)}<div class="message-body"><p><b>${title}</b> ${text}</p></div></div>
`;
}
