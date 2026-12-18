/**
 * The kind of an alert channel in `monitors/config.yml` (F48 M17, appendix §A.2, design §5.3).
 *
 * @remarks
 * Defined with the run history (task 1210), which records each delivery; the alert-channel port (task 1204) adopts it.
 */
export enum AlertChannelKind {
  /** A Slack incoming webhook. */
  slack = 'slack',
  /** Plain-text email over SMTP. */
  email = 'email',
  /** A PagerDuty Events API v2 routing key. */
  pagerduty = 'pagerduty',
  /** A signed Standard Webhooks endpoint. */
  webhook = 'webhook',
}
