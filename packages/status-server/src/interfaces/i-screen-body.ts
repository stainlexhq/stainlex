import type { SafeHtml } from '../services/safe-html.function.js';

/** What is different each time one screen is drawn. */
export interface IScreenBody {
  /** Everything under the heading. */
  content: SafeHtml;
  /** What the last action did; empty for nothing. */
  message?: SafeHtml | string;
  /** The HTTP status; 200 when left out. */
  status?: number;
}
