import type { IStatusMailer } from '@stainlex/status';

/** How the admin sends the mails that a request asks for (F50, design part 2 §9.4). */
export interface IAdminMailOptions {
  /** Sends one message. */
  mailer: IStatusMailer;
  /**
   * Does some work once the answer to the present request has left: on Node after the response is written, on Workers in
   * `waitUntil`. Do not begin it sooner, or the time of the answer tells whether an address is known. The work never
   * rejects.
   */
  runAfterAnswer: (work: () => Promise<void>) => void;
}
