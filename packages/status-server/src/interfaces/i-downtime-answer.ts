import type { SafeHtml } from '../services/safe-html.function.js';

/** What differs between the answers of the screen of one downtime. */
export interface IDowntimeAnswer {
  /** Everything under the heading. */
  content: SafeHtml;
  /** What the last action did. */
  message?: SafeHtml;
  /** The HTTP status: 409 when something else came first, 422 for a form with a value that does not fit. */
  status?: number;
}
