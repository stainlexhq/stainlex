import type { PagerDutySeverity } from '../enums/pagerduty-severity.enum.js';
import type { IPagerDutyCustomDetails } from './i-pagerduty-custom-details.js';

/** The `payload` of a trigger (F48, M17 appendix §D.1; PD-SEND). Field names are PagerDuty's. */
export interface IPagerDutyEventPayload {
  /** The check's one-line failure, at most 1,024 characters. */
  summary: string;
  /** `<location> · <label>`. */
  source: string;
  /** The channel's severity, `error` when it sets none. */
  severity: PagerDutySeverity;
  /** When the run started, ISO 8601 UTC. */
  timestamp: string;
  /** The check's name. */
  component: string;
  /** The failing step and the run that saw it. */
  custom_details: IPagerDutyCustomDetails;
}
