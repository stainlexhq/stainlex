import type { ID1DocumentRow } from './i-d1-document-row.js';

/**
 * One row of `_stainlex_monitor_day` (F50, appendix 2 §G): a group of a day's checks, in name order.
 */
export interface ID1DayRow extends ID1DocumentRow {
  /** The UTC day, `yyyy-mm-dd`. */
  day: string;
  /** The group's place, from 0; the first also names the runs the day has counted. */
  groupIndex: number;
}
