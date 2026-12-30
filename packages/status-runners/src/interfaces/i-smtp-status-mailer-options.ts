/** What a spec changes of an `SmtpStatusMailer` (F50, design part 1 §3). Nothing in `status.yml` reaches it. */
export interface ISmtpStatusMailerOptions {
  /** A PEM certificate authority to trust instead of the system's, for a self-signed relay. */
  trustedCa?: string;
  /** How long to wait for a server that says nothing, in milliseconds. */
  timeoutMs?: number;
  /** How long one message may take in all, in milliseconds; `mailRules.sendLimitMs` without it. */
  sendLimitMs?: number;
}
