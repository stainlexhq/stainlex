import { SuppressionReason, type SuppressionService } from '@stainlex/status';

import { subscriberWords } from '../constants/subscriber-words.constant.js';
import type { AskForLinkService } from './ask-for-link.service.js';
import { safeHtml } from './safe-html.function.js';
import type { SubscriberPageService } from './subscriber-page.service.js';

/**
 * The way out of every email (F50, design part 2 §10.1): one press, or one POST that a mail program sends by itself (RFC 8058).
 *
 * @remarks
 * Nothing may stand in its way. So it asks no question, no limit counts it, it is as good the second time, and it shows its
 * button even while the database cannot be read.
 */
export class LeaveService {
  /**
   * @param suppression - deletes the person.
   * @param pages - draws the frame.
   * @param linkQuestions - offers another link where this one leads to nobody.
   * @param noteLeaving - notes in the private store who left, once the answer has left. It waits for nothing and never throws.
   */
  constructor(
    private readonly suppression: SuppressionService,
    private readonly pages: SubscriberPageService,
    private readonly linkQuestions: AskForLinkService,
    private readonly noteLeaving: () => void,
  ) {}

  /**
   * Shows the button. It changes nothing and does not look the link up: programs that check mail for harm open it too.
   *
   * @returns the page.
   */
  show(): Promise<Response> {
    const { button, ...words } = subscriberWords.leave;
    return this.pages.answer({
      ...words,
      content: safeHtml`<form method="post"><button class="button">${button}</button></form>`,
    });
  }

  /**
   * Deletes the person of a link, whatever state their subscription is in.
   *
   * @param linkToken - the token of the link.
   * @returns the page that says so. For a link of nobody, such as one that was used before, it says that. The status is 200 for
   *   both, because whoever sent it has what they wanted.
   */
  async leave(linkToken: string): Promise<Response> {
    const deletedCount = await this.suppression.deleteAndSuppress(
      { sql: 'SELECT id FROM subscriber WHERE linkToken = ?1', values: [linkToken] },
      SuppressionReason.left,
    );
    if (deletedCount === 0) return this.linkQuestions.answerNobody(200);
    this.noteLeaving();
    const content = this.pages.renderPageLink(subscriberWords.openPage);
    return this.pages.answer({ ...subscriberWords.left, content });
  }
}
