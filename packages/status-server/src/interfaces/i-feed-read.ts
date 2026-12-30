import type { IStatusFeed } from '@stainlex/monitor';

/** What came of reading the feed of one location. */
export interface IFeedRead {
  /** The location, from the file's name. */
  location: string;
  /** The feed; `null` when it could not be read. */
  feed: IStatusFeed | null;
  /** Why it could not be read, without a key in it; `null` when it was. */
  problem: string | null;
}

/** What came of reading the feeds of one store (F50, design part 2 §6.2). */
export interface IFeedStoreRead {
  /** The store's address. */
  store: string;
  /** One read for each location that has a feed there; `null` when the store could not be asked. */
  feeds: readonly IFeedRead[] | null;
  /** Why it could not be asked; `null` when it was. */
  problem: string | null;
}
