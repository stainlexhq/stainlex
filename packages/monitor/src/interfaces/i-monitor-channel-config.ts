import type { IMonitorEmailChannelConfig } from './i-monitor-email-channel-config.js';
import type { IMonitorPagerDutyChannelConfig } from './i-monitor-pagerduty-channel-config.js';
import type { IMonitorSlackRouteConfig } from './i-monitor-slack-route-config.js';
import type { IMonitorWebhookChannelConfig } from './i-monitor-webhook-channel-config.js';

/**
 * One named alert channel of `monitors/config.yml` (F48, M17 appendix §B, design §5.3, G-9): exactly one of `slack`,
 * `email`, `pagerduty` and `webhook`, which the schema enforces.
 */
export interface IMonitorChannelConfig {
  /** A Slack incoming webhook, as a check's own `slack:` route. */
  slack?: IMonitorSlackRouteConfig;
  /** Plain-text email over SMTP. */
  email?: IMonitorEmailChannelConfig;
  /** PagerDuty Events API v2. */
  pagerduty?: IMonitorPagerDutyChannelConfig;
  /** A signed webhook. */
  webhook?: IMonitorWebhookChannelConfig;
  /** `true`: the channel also receives every check that has no `alerts:`; defaults to `false`. */
  default?: boolean;
}
