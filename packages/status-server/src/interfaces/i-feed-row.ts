import type { IKeptFeed } from './i-kept-feed.js';

/** A row of `feedSource` (F50, design appendix §A). */
export interface IFeedRow extends Omit<IKeptFeed, 'feed'> {
  /** The feed as the monitor wrote it. */
  feedJson: string;
}
