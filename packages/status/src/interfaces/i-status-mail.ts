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
  /** How a mail program leaves by itself; every mail to a subscriber has it, and no other. */
  headers?: ILeaveHeaders;
}
