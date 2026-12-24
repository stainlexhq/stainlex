import type { IMailMessage } from '../interfaces/i-mail-message.js';
import type { IMailSendOutcome } from '../interfaces/i-mail-send-outcome.js';

/**
 * Sends one plain-text email through the SMTP relay the user configured (F48, M17 design §5.5, appendix §D.2).
 *
 * @remarks
 * Production binds `NodemailerMailTransport` in core, built per email channel over the environment variable that
 * channel names; a runner with no raw TCP (Workers) binds `RefusingMailTransport`. Specs use an in-memory transport.
 */
export interface IMailTransport {
  /**
   * Makes one send of the message.
   *
   * @param message - the sender, the recipients, the subject and the plain text.
   * @returns whether the relay accepted it, and the SMTP reply code when it refused; a refusal, an unset URL or a
   *   timeout is the outcome's failure, never a rejection.
   */
  send(message: IMailMessage): Promise<IMailSendOutcome>;
}
