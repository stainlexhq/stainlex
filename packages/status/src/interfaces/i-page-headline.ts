import type { PageState } from '../constants/page-icons.constant.js';
import type { SafeHtml } from '../services/safe-html.function.js';
import type { IPageFact } from './i-page-fact.js';

/** What the page says first: what is wrong, since when, and what is affected (F50 look §5). */
export interface IPageHeadline {
  /** The state whose colours it takes, that of the worst part. */
  state: PageState;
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
}
