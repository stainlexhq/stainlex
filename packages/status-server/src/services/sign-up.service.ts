import {
  createStatusId,
  logLine,
  pageWords,
  signUpFormParts,
  SubscriberState,
} from '@stainlex/status';

import { subscriberWords } from '../constants/subscriber-words.constant.js';
import type { INewSubscriberSeed } from '../interfaces/i-new-subscriber-seed.js';
import type { ISignUpParts } from '../interfaces/i-sign-up-parts.js';
import type { ISignUpWish } from '../interfaces/i-sign-up-wish.js';
import { describeError } from './describe-failure.function.js';
import { toSubscriberAddress } from './subscriber-address.function.js';
import { toWishStatements } from './subscriber-wish.function.js';

/**
 * Takes the wish for emails, and asks the person of the address to confirm it (F50, design part 2 §10.1).
 *
 * @remarks
 * Whoever signs up learns nothing about an address. What can be refused is refused by the form alone, in {@link readWish}. All
 * that depends on the address is in {@link keep}, which runs after the answer has left, so its time tells nothing either.
 */
export class SignUpService {
  /** @param parts - what it works with. */
  constructor(private readonly parts: ISignUpParts) {}

  /**
   * Reads the form. It looks at the page's components, and never at its subscribers.
   *
   * @param form - what was sent.
   * @returns the wish; `null` when the address is none, or no component on the page was chosen.
   */
  async readWish(form: FormData): Promise<ISignUpWish | null> {
    const typed = form.get(signUpFormParts.addressField);
    const address = typeof typed === 'string' ? toSubscriberAddress(typed) : null;
    if (address === null) return null;
    const choice = await this.parts.choices.readChoice(form);
    return choice === null ? null : { address, ...choice };
  }

  /**
   * Finds the forms of programs, which fill every field.
   *
   * @param form - what was sent.
   * @returns whether the field is filled that no person sees. A page of before the field existed has none, which is fine.
   */
  isFromProgram(form: FormData): boolean {
    return (form.get(signUpFormParts.trapField) ?? '') !== '';
  }

  /**
   * Keeps a wish, with the mail that asks to confirm it. Run it after the answer. It never rejects: nobody waits for it, so
   * what goes wrong is reported.
   *
   * @param wish - the wish.
   */
  async keep(wish: ISignUpWish): Promise<void> {
    try {
      await this.write(wish);
    } catch (error) {
      this.parts.reportFailure(logLine`A sign-up for emails was lost: ${describeError(error)}`);
    }
  }

  /**
   * Writes the subscriber, their choice and the mail, all or none. For somebody who has ever confirmed there is only the mail,
   * by which they can change their choice themselves; so too when their address refused mail since. An address that has had its mails gets no more, but the newest choice counts.
   */
  private async write(wish: ISignUpWish): Promise<void> {
    const { linkMails, store } = this.parts;
    const known = await linkMails.findAddress(wish.address);
    if (known === null) return;
    const isNew = known.state === null || known.state === SubscriberState.unconfirmed;
    if (!isNew) return linkMails.queueMail(known);
    const mail = await linkMails.buildMail(known);
    await store.outsideWrites.write([...toWishStatements(known, wish, this.createSeed()), ...mail]);
  }

  /** @returns what a new row is made with, and the proof of where the wish came from. */
  private createSeed(): INewSubscriberSeed {
    const { clock, publicUrl, random, secretSource } = this.parts;
    const consent = {
      at: clock.now().getTime(),
      text: pageWords.signUp.promise,
      source: subscriberWords.formSource(publicUrl),
    };
    return { id: createStatusId(random), linkToken: secretSource.createSecret(), consent };
  }
}
