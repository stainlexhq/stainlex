import type { ISiteImportedDay } from './i-site-imported-day.js';

/** Rows of `componentDay` with the same downtime on days next to each other, as the public model's query gives it (F50, appendix §A). */
export interface ISiteImportedDayRow extends ISiteImportedDay {
  /** The component it belongs to. */
  componentId: string;
}
