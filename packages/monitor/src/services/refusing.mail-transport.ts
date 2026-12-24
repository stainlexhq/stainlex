import type { IMailSendOutcome } from '../interfaces/i-mail-send-outcome.js';
import type { IMailTransport } from '../ports/mail-transport.port.js';

/**
 * The mail transport of a runner that has no raw TCP (Workers): a send that reaches it is not delivered.
 */
export class RefusingMailTransport implements IMailTransport {
  /**
   * Refuses a send.
   *
   * @returns an outcome that is not delivered, with no reply code, permanent and the reason "email is not supported on this
   *   runner".
   */
  send(): Promise<IMailSendOutcome> {
    return Promise.resolve({
      isDelivered: false,
      replyCode: null,
      isPermanent: true,
      reason: 'email is not supported on this runner',
    });
  }
}
