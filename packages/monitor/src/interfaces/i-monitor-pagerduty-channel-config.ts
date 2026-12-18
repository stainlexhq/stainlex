import type { PagerDutySeverity } from '../enums/pagerduty-severity.enum.js';

/**
 * A PagerDuty channel of `monitors/config.yml` (F48, M17 appendix §B, design §5.6): Events API v2 incidents.
 */
export interface IMonitorPagerDutyChannelConfig {
  /** The integration's routing key, written as exactly `{{env.NAME}}`. */
  routingKey: string;
  /** The severity a trigger carries. */
  severity?: PagerDutySeverity;
  /** The prefix of each incident's dedup key. */
  dedupKeyPrefix?: string;
}
