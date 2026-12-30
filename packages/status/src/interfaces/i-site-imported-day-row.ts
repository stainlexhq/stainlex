import type { ISiteImportedDay } from './i-site-imported-day.js';

/** A row of `componentDay` as the public model's query gives it (F50, appendix §A). */
export interface ISiteImportedDayRow extends ISiteImportedDay {
  /** The component it belongs to. */
  componentId: string;
}
