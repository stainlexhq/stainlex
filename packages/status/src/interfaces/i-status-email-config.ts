/** The `email` part of `status.yml` (F50, design appendix §B). */
export interface IStatusEmailConfig {
  /** The SMTP address with its login: a secret. */
  smtpUrl: string;
  /** Who the mail is from. */
  from: string;
  /** Where the answer to a message goes; without it, to the sender. */
  replyTo?: string;
  /** The most messages that go to subscribers in one second. */
  perSecond: number;
  /** How many messages the provider takes in a day, as it told the team; unknown without it. */
  perDay?: number;
}
