import { mailWords } from '../constants/mail-words.constant.js';
import type { IMailContent } from '../interfaces/i-mail-content.js';
import type { IMailFact } from '../interfaces/i-mail-fact.js';
import type { IMailUpdate } from '../interfaces/i-mail-update.js';

/** The line that sets the footer apart, as in a signature. */
const footerRule = '--';

/**
 * Writes a mail to a subscriber as plain text (F50, task 1792): the same words as the HTML, in the same order, for readers whose
 * program shows no HTML and for the part every program keeps beside it.
 *
 * @remarks
 * The text of an update is the team's Markdown as it was typed, which reads well as it is. Nothing here is made into markup, so
 * nothing in it needs escaping, and a line break in a name is kept out of the subject by `SubscriberMailService`, not here.
 */
export class MailTextService {
  /**
   * @param content - what the mail says.
   * @returns the text, with LF line ends and one at the end.
   */
  render(content: IMailContent): string {
    const blocks = [
      content.stateWord === ''
        ? content.title
        : `${content.stateWord}
${content.title}`,
      content.lead,
      ...this.renderFacts(content.facts),
      content.newest === null ? null : this.renderUpdate(content.newest),
      this.renderEarlier(content.earlier),
      `${content.action.label}: ${content.action.url}`,
      content.afterAction,
      this.renderFooter(content),
    ];
    const text = [content.pageName, ...blocks.filter((block) => block !== null)].join('\n\n');
    return `${text.replaceAll('\r\n', '\n')}\n`;
  }

  /** @returns the facts as one block, which is empty without any. */
  private renderFacts(facts: readonly IMailFact[]): string[] {
    if (facts.length === 0) return [];
    const lines = facts.map(
      ({ label, values }) => `${label}: ${values.join(`\n${' '.repeat(label.length + 2)}`)}`,
    );
    return [lines.join('\n')];
  }

  /** @returns an update with its heading over it. */
  private renderUpdate({ heading, text }: IMailUpdate): string {
    return `${heading}\n${text}`;
  }

  /** @returns the earlier updates under their own heading; `null` without any. */
  private renderEarlier(updates: readonly IMailUpdate[]): string | null {
    if (updates.length === 0) return null;
    return [mailWords.updates.earlier, ...updates.map((update) => this.renderUpdate(update))].join(
      '\n\n',
    );
  }

  /** @returns why the person gets the mail, how to change it or leave, and whose time the times are; `null` for a mail with none of them. */
  private renderFooter({ footerLinks, reason, timeNote }: IMailContent): string | null {
    const lines = [
      reason,
      ...footerLinks.map(({ label, url }) => `${label}: ${url}`),
      timeNote,
    ].filter((line) => line !== null);
    return lines.length === 0 ? null : [footerRule, ...lines].join('\n');
  }
}
