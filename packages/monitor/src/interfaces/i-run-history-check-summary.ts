import type { IRunHistoryCheckFacts } from './i-run-history-check-facts.js';
import type { IRunHistoryDay } from './i-run-history-day.js';
import type { IRunHistoryDelivery } from './i-run-history-delivery.js';
import type { IRunHistoryLastFailure } from './i-run-history-last-failure.js';
import type { IRunHistoryResult } from './i-run-history-result.js';

/**
 * One check of a location's summary (F48 M17, appendix §A.4). Its facts are the newest run's (ruling R35).
 */
export interface IRunHistoryCheckSummary extends IRunHistoryCheckFacts {
  /** The check's name. */
  name: string;
  /** The newest `historyRecentKept` results, oldest first. */
  recent: IRunHistoryResult[];
  /** The newest `keepDays` UTC days with a result, oldest first. */
  days: IRunHistoryDay[];
  /** The newest failure; `null` when none is recorded. */
  lastFailure: IRunHistoryLastFailure | null;
  /** The sequence of the open quorum claim (design 2 §7.5); `null` when none is open. */
  openClaim: number | null;
  /**
   * The newest `historyDeliveryKept` alert deliveries that named the check, newest first (ruling R29). Absent in a
   * summary written before it was added, and while no delivery has named the check.
   */
  deliveries?: IRunHistoryDelivery[];
}
