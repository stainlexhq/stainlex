/** How a subscriber is told (F50, appendix §A): the values of the `channel` columns of `subscriber` and `mailPause`. */
export enum SubscriberChannel {
  /** Email: the one channel that Core sends on. The others come in imports, and are held. */
  email = 'email',
  /** A text message. */
  sms = 'sms',
  /** A call to an address of the subscriber's own. */
  webhook = 'webhook',
  /** A Slack channel. */
  slack = 'slack',
  /** A Microsoft Teams channel. */
  teams = 'teams',
}
