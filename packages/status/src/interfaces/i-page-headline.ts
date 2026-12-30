import type { PageState } from '../interfaces/i-page-state.js';
import type { SafeHtml } from '../services/safe-html.function.js';
import type { IPageFact } from './i-page-fact.js';

/** What the page says first: what is wrong, since when, and what is affected (F50 look §5). */
export interface IPageHeadline {
  /** The state whose colours it takes, that of the worst part; `null` for a page that has no state of its own. */
  state: PageState | null;
  /** The words before the highlighted phrase. */
  before: string;
  /** The highlighted phrase; empty when an incident's name is the headline. */
  highlighted: string;
  /** The words after it. */
  after: string;
  /** The line under it; `null` for none. */
  lede: SafeHtml | null;
  /** The facts under that. */
  facts: IPageFact[];
  /**
   * Whether it and its facts rest on the states of other status pages, which nobody knows any more once the page is out of
   * date (F50, hub design H5). The line under it says that for itself.
   */
  isAboutStates?: boolean;
}
