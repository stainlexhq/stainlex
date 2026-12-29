/** The `email` part of `status.yml` (F50, design appendix §B). */
export interface IStatusEmailConfig {
  /** The SMTP address with its login: a secret. */
  smtpUrl: string;
  /** Who the mail is from. */
  from: string;
}
