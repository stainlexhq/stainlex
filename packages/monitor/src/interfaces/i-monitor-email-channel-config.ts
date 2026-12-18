/**
 * An email channel of `monitors/config.yml` (F48, M17 appendix §B, design §5.5): plain text over SMTP.
 */
export interface IMonitorEmailChannelConfig {
  /** The SMTP URL with its credentials (`smtp://` or `smtps://`), written as exactly `{{env.NAME}}`. */
  smtp: string;
  /** The sender address. */
  from: string;
  /** The recipient addresses, at least one, without repeats. */
  to: string[];
}
