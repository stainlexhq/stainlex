import type { ISiteStatusSpan } from './i-site-status-span.js';

/** A row of `componentStatusSpan` as the public model's query gives it (F50, appendix §A). */
export interface ISiteSpanRow extends ISiteStatusSpan {
  /** The component it belongs to. */
  componentId: string;
}
