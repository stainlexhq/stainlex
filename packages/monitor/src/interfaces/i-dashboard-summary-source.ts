import type { IAlertClaimStore } from '../ports/alert-claim-store.port.js';
import type { IRunHistoryStore } from '../ports/run-history-store.port.js';
import type { IRunHistorySummary } from './i-run-history-summary.js';

/**
 * A readable location summary and the store it came from, so the dashboard reads that location's failure details from
 * the same store (F48 M17, design §4.7).
 */
export interface IDashboardSummarySource {
  /** The `--history` value it was read from. */
  history: string;
  /** The store of that history. */
  store: IRunHistoryStore & IAlertClaimStore;
  /** The location's summary. */
  summary: IRunHistorySummary;
}
