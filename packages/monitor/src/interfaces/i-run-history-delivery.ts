import type { IDeliveryResult } from './i-delivery-result.js';

/**
 * One alert delivery a check's summary keeps (F48 M17, ruling R29): a run record's delivery that names the check,
 * with the run it came from. The record already redacted its channel and reason.
 */
export interface IRunHistoryDelivery extends Omit<IDeliveryResult, 'checks'> {
  /** When the alerting run started, ISO 8601 UTC. */
  startedAt: string;
  /** The alerting run's id. */
  runId: string;
}
