import type { IStatusFeed } from './i-status-feed.js';

/**
 * What reading one location's status feed gave (F50, appendix 2 §G), as `IRunHistorySummaryRead` is for the summary.
 */
export interface IStatusFeedRead {
  /** The feed; `null` when it is missing or unreadable. */
  feed: IStatusFeed | null;
  /** Why it was unreadable, naming the cause and never the content; `null` when it was read or is missing. */
  problem: string | null;
  /** Whether the store could not be reached or read; `false` when the content is what is wrong. */
  isAccessFailure: boolean;
  /** `true` for a store that keeps no feed at all, whose `problem` says what to do; absent for every other. */
  isUnsupported?: true;
}
