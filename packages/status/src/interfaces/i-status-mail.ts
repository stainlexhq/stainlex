import type { ILeaveHeaders } from './i-leave-headers.js';

/**
 * One email of the status page (F50, design part 1 §3).
 *
 * @remarks
 * The sender's address and the reply address are the host's, from `email` in `status.yml`, so the mailer adds them.
 */
export interface IStatusMail {
  /** The one address the message goes to: people never share a "To". */
  to: string;
  /** The subject line. */
  subject: string;
  /** The plain-text body. */
  text: string;
  /**
   * The `Message-ID`, as `name@host`. A message that may go twice has the same one both times, so that a mail program can show
   * it once; without it the mailer makes one.
   */
  messageId?: string;
  /** The same message as HTML, for mail programs that draw it. Tables and inline styles; it loads nothing but the page's logo. */
  html?: string;
  /** How a mail program leaves by itself; every mail to a subscriber has it, and no other. */
  headers?: ILeaveHeaders;
}
