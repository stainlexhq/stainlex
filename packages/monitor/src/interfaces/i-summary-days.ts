import type { ICheckDay } from './i-check-day.js';

/**
 * The days a location's summary still holds (F50, appendix 2 §G): those written before daily files were, and those of a
 * D1 database that has no table for them yet.
 */
export interface ISummaryDays {
  /** Which summary they were last changed in; a daily file that names it holds its day of them already. */
  updatedAt: string;
  /** Each check's figures by UTC day, `yyyy-mm-dd`. */
  checksByDate: ReadonlyMap<string, ICheckDay['checks']>;
}
