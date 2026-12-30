import type { ICheckDay } from './i-check-day.js';

/**
 * What reading one daily file gave (F50, appendix 2 §G), as `IRunHistorySummaryRead` is for the summary.
 */
export interface ICheckDayRead {
  /** The UTC day it was read for, `yyyy-mm-dd`. */
  date: string;
  /** The day; `null` when it is missing or unreadable. */
  day: ICheckDay | null;
  /** Why it was unreadable, naming the cause and never the content; `null` when it was read or is missing. */
  problem: string | null;
  /** The store's opaque version of what it read, passed back to `writeDay`; `null` when the day is missing. */
  revision: string | null;
  /**
   * Whether the stored day must be left as it is: the store could not be read, or a newer stainlex wrote the day.
   * `false` for content that is damaged, which the next write replaces.
   */
  isAccessFailure: boolean;
  /** `true` for a store that has no place for daily files yet, whose `problem` says what to do; absent otherwise. */
  isUnsupported?: true;
}
