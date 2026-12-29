import type { SafeHtml } from '../services/safe-html.function.js';

/** What a screen says above its content (F50, look guide §6): what the last action did, a question, or a problem. */
export interface IAdminMessage {
  /** Which of the three it is. */
  tone: 'done' | 'ask' | 'bad';
  /** The news in one short sentence. */
  title: string;
  /** The rest. */
  text: SafeHtml | string;
}
