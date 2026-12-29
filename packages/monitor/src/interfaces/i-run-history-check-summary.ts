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
  /**
   * The UTC days not in daily files yet, oldest first (F50, appendix 2 §G): empty but for a summary written before F50
   * whose days are still being moved, and in a D1 database with no table for daily files, which keeps the newest
   * `keepDays` here. The dashboard's model holds every day it shows here. Never absent, as a stainlex before F50 refuses
   * a summary without it.
   */
  days: IRunHistoryDay[];
  /** The newest failure; `null` when none is recorded. */
  lastFailure: IRunHistoryLastFailure | null;
  /** The sequence of the open quorum claim (design 2 §7.5); `null` when none is open. */
  openClaim: number | null;
  /**
   * The `seq` of the newest quorum claim this location has seen (design 2 §7.5 step 3): a location whose own is older
   * lists the claims, so no location keeps acting on a claim another has replaced. Absent until a quorum claims or reads
   * one.
   */
  lastClaimSeq?: number;
  /**
   * The newest `historyDeliveryKept` alert deliveries that named the check, newest first (ruling R29). Absent in a
   * summary written before it was added, and while no delivery has named the check.
   */
  deliveries?: IRunHistoryDelivery[];
}
