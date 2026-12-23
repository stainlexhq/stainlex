import type { IDeliveryResult } from './i-delivery-result.js';
import type { IMonitorNotificationResult } from './i-monitor-notification-result.js';
import type { IPagerDutyIncidentOutcome } from './i-pagerduty-incident-outcome.js';

/**
 * What a run's alert fan-out came to (F48, M17 design §3.2, G-24): every delivery, and the Slack ones again in
 * today's `notifications` shape, so the report's existing readers keep working.
 */
export interface IRunDeliveries {
  /** One per channel message, channel by channel; a channel with no message has one `notSent` entry. */
  deliveries: IDeliveryResult[];
  /** One per Slack channel, from its delivery: `webhook` is the channel's `{{env.NAME}}` reference. */
  notifications: IMonitorNotificationResult[];
  /** What came of each PagerDuty event, for the state's `openIncidents`. */
  incidentOutcomes: IPagerDutyIncidentOutcome[];
  /** Each selected check's name to the names of the channels routed to it this run; `[]` for a check with none. */
  routedChannels: ReadonlyMap<string, readonly string[]>;
}
