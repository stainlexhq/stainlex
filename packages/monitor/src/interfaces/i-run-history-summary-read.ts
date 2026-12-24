import type { IRunHistorySummary } from './i-run-history-summary.js';

/**
 * What reading one location's summary gave (F48 M17, appendix §A.1), as `IMonitorStateRead` is for the state.
 */
export interface IRunHistorySummaryRead {
  /** The summary; `null` when it is missing or unreadable. */
  summary: IRunHistorySummary | null;
  /** Why it was unreadable, naming the cause and never the content; `null` when it was read or is missing. */
  problem: string | null;
  /** The store's opaque version of what it read, passed back to `writeSummary`; `null` without versions. */
  revision: string | null;
  /**
   * Whether the store could not be reached or read, so the stored summary stays and is not written over. `false` for a
   * read that reached the object, including one whose content is invalid: that summary is replaced, which heals it.
   */
  isAccessFailure: boolean;
}
