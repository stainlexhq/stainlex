import type { IStatusMail } from '../interfaces/i-status-mail.js';
import type { IStatusMailOutcome } from '../interfaces/i-status-mail-outcome.js';

/**
 * Sends the status page's email (F50, design part 1 §3), over SMTP or Cloudflare's own service.
 *
 * @remarks
 * One attempt per call: trying again is the caller's rule. After `mailRules.sendLimitMs` the attempt is over, and nothing of it
 * may go out any more.
 */
export interface IStatusMailer {
  /**
   * Makes one attempt to send one message.
   *
   * @param mail - the address, the subject and the text.
   * @returns whether the provider accepted it, and else what that means for this message and for the others; a refusal or a network error is
   *   the outcome, never a rejection.
   */
  send(mail: IStatusMail): Promise<IStatusMailOutcome>;
}
