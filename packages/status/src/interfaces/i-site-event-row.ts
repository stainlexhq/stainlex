import type { ISiteEvent } from './i-site-event.js';

/** A public row of `incident` as the public model's query gives it (F50, appendix §A). */
export interface ISiteEventRow extends Omit<ISiteEvent, 'postmortem' | 'components' | 'updates'> {
  /** The postmortem's text, which is private until `postmortemPublishedAtMs` is set. */
  postmortemText: string | null;
  /** When the postmortem was published; `null` while it is private. */
  postmortemPublishedAtMs: number | null;
}
