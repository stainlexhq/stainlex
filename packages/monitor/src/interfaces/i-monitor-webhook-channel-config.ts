/**
 * A signed webhook channel of `monitors/config.yml` (F48, M17 appendix §B and §D.3): Standard Webhooks signatures.
 */
export interface IMonitorWebhookChannelConfig {
  /** Where each event is posted, written as exactly `{{env.NAME}}`. */
  url: string;
  /** The signing secret, written as exactly `{{env.NAME}}`. */
  secret: string;
}
