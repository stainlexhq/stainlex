import type { PageState } from './i-page-state.js';
import type { IStatusWords } from './i-status-words.js';

/** How the page shows and says one state of a listed status page (F50, hub design H4.3). */
export interface ILinkedStateWords extends IStatusWords {
  /** Its mark. */
  mark: PageState;
  /** What the page "reports" when it has this state, such as `a partial outage`. */
  reported: string;
}
