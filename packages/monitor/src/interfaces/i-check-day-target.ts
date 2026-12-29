import type { ICheckDay } from './i-check-day.js';
import type { ICheckDayRead } from './i-check-day-read.js';

/**
 * One daily file to change (F50, appendix 2 §G).
 */
export interface ICheckDayTarget {
  /** The location. */
  location: string;
  /** The UTC day, `yyyy-mm-dd`. */
  date: string;
  /** The day as the run knows it already; `null` to read it from the store. */
  known: ICheckDayRead | null;
  /** Gives the day to keep for the day as it is stored; called again when another run changed it in between. */
  change: (day: ICheckDay | null) => ICheckDay;
}
