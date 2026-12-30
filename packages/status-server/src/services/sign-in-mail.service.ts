import type { IStatusMailer, IStatusMailOutcome, IStatusReader } from '@stainlex/status';

import { signInMailWords } from '../constants/sign-in-mail-words.constant.js';
import { readPage } from './read-page.function.js';

/** Writes the mail with a sign-in link (F50, design part 2 §9.4). */
export class SignInMailService {
  /**
   * @param reader - reads the name of the page.
   * @param mailer - sends one message.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly mailer: IStatusMailer,
  ) {}

  /**
   * Sends a link to one person.
   *
   * @param emailAddress - the person's address, as the database has it.
   * @param link - the whole address of the link. It holds the secret: it goes nowhere else.
   * @returns what the mail provider said.
   */
  async sendLink(emailAddress: string, link: string): Promise<IStatusMailOutcome> {
    const page = await readPage(this.reader);
    const pageName = (page?.name ?? signInMailWords.unnamedPage).replace(/\s+/g, ' ');
    const paragraphs = [
      `${signInMailWords.request} ${pageName}:`,
      link,
      signInMailWords.rules,
      signInMailWords.notYou,
    ];
    return this.mailer.send({
      to: emailAddress,
      subject: `${signInMailWords.subject} ${pageName}`,
      text: `${paragraphs.join('\n\n')}\n`,
    });
  }
}
