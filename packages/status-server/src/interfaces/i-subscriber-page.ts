import type { SafeHtml } from '../services/safe-html.function.js';

/** What a page of the subscriber port says first (F50, design part 2 §10.1). */
export interface ISubscriberPageWords {
  /** The heading. */
  title: string;
  /** What stands under it. */
  text: string;
}

/** One page of the subscriber port, before it has its frame. */
export interface ISubscriberPage extends ISubscriberPageWords {
  /** What stands under the text: a form or a link. */
  content: SafeHtml;
}
