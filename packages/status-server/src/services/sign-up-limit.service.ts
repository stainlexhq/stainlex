import { logLine, type NoticeKind } from '@stainlex/status';

import { signUpRates } from '../constants/sign-up-rates.constant.js';
import { subscriberWords } from '../constants/subscriber-words.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { ISignUpLimitParts } from '../interfaces/i-sign-up-limit-parts.js';
import { formatMoment } from './format-moment.function.js';

/**
 * Keeps anybody from having us write to thousands of strangers, or to one again and again (F50, design part 2 §10.1).
 *
 * @remarks
 * The limit for the whole page may show in an answer, since it says nothing of any address. The one for an address never may:
 * a no would tell that somebody asked before.
 */
export class SignUpLimitService {
  /** @param parts - what it works with. */
  constructor(private readonly parts: ISignUpLimitParts) {}

  /**
   * Counts a sign-up on the page, whoever it is for, and tells the team when there are too many. Ask before the answer.
   *
   * @throws {RequestRefusedException} 429 with `Retry-After` while sign-up is paused.
   */
  async countSignUp(): Promise<void> {
    try {
      await this.parts.rateLimits.count(signUpRates.page, ['signUpPage']);
    } catch (error) {
      if (error instanceof RequestRefusedException) {
        const waitSeconds = Number(error.headers.get('Retry-After'));
        this.parts.runAfterAnswer(() => this.reportPause(waitSeconds));
      }
      throw error;
    }
  }

  /**
   * Counts a mail to an address that somebody typed. Ask after the answer, and do not show a no.
   *
   * @param kind - what the mail is. The links to confirm and to change count apart, so that whoever has just confirmed can still
   *   change their choice; a stranger can cause only one of the two.
   * @param addressHash - the keyed hash of the address.
   * @returns whether it may go out.
   */
  async hasRoomForMail(kind: NoticeKind, addressHash: string): Promise<boolean> {
    const { rateLimits } = this.parts;
    const { mailGap, mailOfTheDay, mailsADay } = signUpRates;
    if (!(await rateLimits.isWithinRate(mailGap, ['mailGap', kind, addressHash]))) return false;
    for (let place = 1; place <= mailsADay; place += 1) {
      const bucketParts = ['mailOfTheDay', kind, addressHash, String(place)];
      if (await rateLimits.isWithinRate(mailOfTheDay, bucketParts)) return true;
    }
    return false;
  }

  /** Tells the team once an hour, in the log too. It never rejects: nobody waits for it. */
  private async reportPause(waitSeconds: number): Promise<void> {
    const { alerts, clock, rateLimits, reportFailure } = this.parts;
    const { maxRequests } = signUpRates.page;
    // Without the database the message may come twice, which is better than never.
    const isFirst = await rateLimits
      .isWithinRate(signUpRates.pauseReport, ['signUpPauseReport'])
      .catch(() => true);
    if (!isFirst) return;
    const until = formatMoment(clock.now().getTime() + waitSeconds * 1_000);
    reportFailure(logLine`Sign-up by email is paused until ${until}: ${maxRequests} in an hour`);
    const { text, title } = subscriberWords.pauseAlert;
    await alerts.tell({ title, text: text(maxRequests, until), link: null });
  }
}
