/**
 * One plain-text email to send through an SMTP relay (F48, M17 design §5.5, appendix §D.2).
 *
 * @remarks
 * There is no HTML part: the channel sends `text/plain` only.
 */
export interface IMailMessage {
  /** The sender address, from the email channel's `from`. */
  from: string;
  /** The recipient addresses, from the email channel's `to`. */
  to: readonly string[];
  /** The subject line: the Slack card's top line in plain text, at most 200 characters. */
  subject: string;
  /** The plain-text body: the failure blocks, the report location and the runner line. */
  text: string;
}
