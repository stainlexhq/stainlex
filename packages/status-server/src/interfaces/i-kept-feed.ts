import type { IStatusFeed } from '@stainlex/monitor';

/** The last good feed of a location (F50, appendix §A, table `feedSource`). */
export interface IKeptFeed {
  /** The address of the store it is from. */
  store: string;
  /** The location. */
  location: string;
  /** The feed, however old it is. */
  feed: IStatusFeed;
}
