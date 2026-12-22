import type { IRunHistoryDelivery } from './i-run-history-delivery.js';

/**
 * One alerting run of a check, as its page's "Alerts sent" shows it (F48 M17, ruling R29): the deliveries one run at
 * one location made that named the check.
 */
export interface IDashboardAlertRun {
  /** The location the run ran in. */
  location: string;
  /** When the run started, ISO 8601 UTC. */
  startedAt: string;
  /** The run's id. */
  runId: string;
  /** Its deliveries that named the check, in the order the run made them. */
  deliveries: IRunHistoryDelivery[];
}
