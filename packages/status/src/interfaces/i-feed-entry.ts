import type { SafeHtml } from '../services/safe-html.function.js';

/** One incident or downtime in the feeds, whichever format they have (F50, design appendix §E). */
export interface IFeedEntry {
  /** The whole address of the event's own page. It never changes, so it is the entry's id too. */
  address: string;
  /** The event's name. */
  title: string;
  /** When the event came on the page. */
  publishedAtMs: number;
  /** When the event or its postmortem was last changed. */
  updatedAtMs: number;
  /** Everything that was said about it. */
  content: SafeHtml;
}
