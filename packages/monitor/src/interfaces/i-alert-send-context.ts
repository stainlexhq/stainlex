import type { IPagerDutyIncidentOutcome } from './i-pagerduty-incident-outcome.js';

/**
 * What every send of one run's alert fan-out shares (F48, M17 design §5.4): the destinations already sent to, for the
 * spacing, the PagerDuty outcomes, and the run's signal.
 */
export interface IAlertSendContext {
  /** `<kind> <destination>` of every destination sent to so far in the run. */
  sentTo: Set<string>;
  /** What came of each PagerDuty event sent so far in the run. */
  incidentOutcomes: IPagerDutyIncidentOutcome[];
  /** The channels one of whose events ended retryable in this run: their later events are not retried. */
  stalledChannels: Set<string>;
  /** Stops the waits and the sends. */
  signal: AbortSignal;
}
