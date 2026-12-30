import type { PageState } from '../interfaces/i-page-state.js';
import type { SafeHtml } from '../services/safe-html.function.js';
import type { IPageFact } from './i-page-fact.js';

/** What stands at the top of a public page (F50 look §4). A page draws only what it gives. */
export interface IPageHero {
  /** The headline. */
  title: SafeHtml | string;
  /** The state whose colours it takes; `null` for a page that is not about one. */
  tone?: PageState | null;
  /** Attributes for the page's script, such as a planned window. */
  attributes?: SafeHtml | string;
  /** The small line over the headline. */
  above?: SafeHtml | null;
  /** The line under it. */
  lede?: SafeHtml | string | null;
  /** The facts under that. */
  facts?: readonly IPageFact[];
  /** Attributes of the facts for the page's script. */
  factAttributes?: SafeHtml | string;
}
