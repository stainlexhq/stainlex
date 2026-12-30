import type { IFeedEntry } from './i-feed-entry.js';

/** What the RSS and the Atom feed of a page both say (F50, design appendix §E). */
export interface IFeed {
  /** The name of the page, such as `Larkmoor status`. */
  title: string;
  /** What the page is about. */
  description: string;
  /** Whose page it is, such as `Larkmoor`. */
  author: string;
  /** The whole address of the front page. */
  pageAddress: string;
  /** When the page last changed. */
  updatedAtMs: number;
  /** The events, the last that came on the page first. */
  entries: readonly IFeedEntry[];
}
