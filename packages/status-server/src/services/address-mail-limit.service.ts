import type { NoticeKind } from '@stainlex/status';

import { signUpRates } from '../constants/sign-up-rates.constant.js';
import type { RateLimitService } from './rate-limit.service.js';

/** Keeps anybody from having us write to one address again and again (F50, design part 2 §10.1). */
export class AddressMailLimitService {
  /** @param rateLimits - counts. */
  constructor(private readonly rateLimits: RateLimitService) {}

  /**
   * Counts a mail to an address that somebody typed. Ask after the answer, and do not show a no.
   *
   * @param kind - what the mail is. The links to confirm and to change count apart, so that whoever has just confirmed can still
   *   change their choice; a stranger can cause only one of the two.
   * @param mailboxHash - the keyed hash of the mailbox, `IKnownAddress.mailboxHash`.
   * @returns whether it may go out.
   */
  async hasRoomForMail(kind: NoticeKind, mailboxHash: string): Promise<boolean> {
    const { rateLimits } = this;
    const { mailGap, mailOfTheDay, mailsADay } = signUpRates;
    if (!(await rateLimits.isWithinRate(mailGap, ['mailGap', kind, mailboxHash]))) return false;
    for (let place = 1; place <= mailsADay; place += 1) {
      const bucketParts = ['mailOfTheDay', kind, mailboxHash, String(place)];
      if (await rateLimits.isWithinRate(mailOfTheDay, bucketParts)) return true;
    }
    return false;
  }
}
