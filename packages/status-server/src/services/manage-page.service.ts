import { renderChoices, signUpFormParts, SubscriberState } from '@stainlex/status';

import { adminIcons } from '../constants/admin-icons.constant.js';
import { subscriberWords } from '../constants/subscriber-words.constant.js';
import type { ISubscriberRecord } from '../interfaces/i-subscriber-record.js';
import type { AskForLinkService } from './ask-for-link.service.js';
import { formatMoment } from './format-moment.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import type { SubscriberChoiceService } from './subscriber-choice.service.js';
import type { SubscriberPageService } from './subscriber-page.service.js';
import type { SubscriberRecordService } from './subscriber-record.service.js';

const words = subscriberWords.manage;

/** Shows that the list opens. The port's pages have no sheet of icons, so the drawing stands in the page. */
const chevron = safeHtml`<svg class="icon icon-chevron" viewBox="0 0 16 16" aria-hidden="true">${adminIcons.chevron}</svg>`;

/** What came of sending the form; `null` when the page was only opened. */
type SaveOutcome = 'saved' | 'missing' | null;

/**
 * A subscriber's own page, behind the link that only their mailbox gets (F50, design part 2 §10.1 and part 3 §17): what they
 * hear of, what we keep of them, all of it as a file, and the way out.
 */
export class ManagePageService {
  /**
   * @param records - reads and changes what is kept.
   * @param choices - reads the choice in the form.
   * @param pages - draws the frame.
   * @param linkQuestions - offers another link where this one leads to nobody.
   */
  constructor(
    private readonly records: SubscriberRecordService,
    private readonly choices: SubscriberChoiceService,
    private readonly pages: SubscriberPageService,
    private readonly linkQuestions: AskForLinkService,
  ) {}

  /**
   * Shows the person their subscription, or gives them the file with all that is kept of them.
   *
   * @param linkToken - the token of the link.
   * @param isDownload - whether they want the file.
   * @returns the page or the file; the way to their button for somebody who has not confirmed.
   */
  async show(linkToken: string, isDownload: boolean): Promise<Response> {
    const record = await this.records.find(linkToken);
    if (record === null) return this.linkQuestions.answerNobody(404);
    if (record.state === SubscriberState.unconfirmed) return toConfirmPage(linkToken);
    return isDownload ? this.answerFile(record) : this.answerRecord(linkToken, record, null);
  }

  /**
   * Keeps another choice.
   *
   * @param linkToken - the token of the link.
   * @param form - the form that was sent.
   * @returns the page, which says that it is saved, or what is missing.
   */
  async save(linkToken: string, form: FormData): Promise<Response> {
    const record = await this.records.find(linkToken);
    if (record === null || record.state === SubscriberState.unconfirmed) {
      return this.show(linkToken, false);
    }
    const choice = await this.choices.readChoice(form);
    if (choice === null) return this.answerRecord(linkToken, toSentRecord(record, form), 'missing');
    await this.records.change(linkToken, record, choice);
    const changed = await this.records.find(linkToken);
    return changed === null
      ? this.linkQuestions.answerNobody(404)
      : this.answerRecord(linkToken, changed, 'saved');
  }

  private async answerFile(record: ISubscriberRecord): Promise<Response> {
    const file = await this.records.collectExport(record);
    return new Response(`${JSON.stringify(file, null, 2)}\n`, {
      headers: {
        'Content-Type': 'application/json',
        'Content-Disposition': 'attachment; filename="my-emails.json"',
      },
    });
  }

  private answerRecord(
    linkToken: string,
    record: ISubscriberRecord,
    outcome: SaveOutcome,
  ): Promise<Response> {
    const { address, choices, isWholePage, pageName, quarantinedAt } = record;
    const refusing =
      quarantinedAt === null ? '' : safeHtml`<p class="lead small">${words.refusing}</p>\n`;
    const content = safeHtml`${refusing}<form method="post" class="subscribe">
${renderOutcome(outcome)}${renderChoices(choices, isWholePage)}
<button class="button">${words.save}</button>
</form>
${renderKept(record)}
<div class="door-next"><form method="post" action="/leave/${linkToken}"><button class="button button-secondary">${subscriberWords.leave.button}</button></form></div>
<p class="lead small">${words.leaveNote}</p>`;
    return this.pages.answer(
      { title: words.title, text: words.text(pageName, address), content },
      outcome === 'missing' ? 400 : 200,
    );
  }
}

/** @returns the person with the choice as the form had it: "Only these" with none, or, without any answer, what is kept. */
function toSentRecord(record: ISubscriberRecord, form: FormData): ISubscriberRecord {
  if (form.get(signUpFormParts.scopeField) !== signUpFormParts.someComponents) return record;
  const choices = record.choices.map((choice) => ({ ...choice, isChosen: false }));
  return { ...record, isWholePage: false, choices };
}

/** @returns the way to the page with the button, for a sign-up that nobody has confirmed. */
function toConfirmPage(linkToken: string): Response {
  return new Response(null, { status: 303, headers: { Location: `/confirm/${linkToken}` } });
}

/** @returns what came of sending the form, which a screen reader says aloud. */
function renderOutcome(outcome: SaveOutcome): SafeHtml | string {
  if (outcome === null) return '';
  const role = outcome === 'saved' ? 'status' : 'alert';
  return safeHtml`<p class="small" role="${role}">${words[outcome]}</p>
`;
}

/** @returns all that is kept, closed until somebody wants to see it. */
function renderKept({ address, confirmedAt, consent, createdAt }: ISubscriberRecord): SafeHtml {
  const facts: ReadonlyArray<readonly [string, string]> = [
    [words.address, address],
    [words.signedUp, formatMoment(createdAt)],
    ...(confirmedAt === null ? [] : [[words.confirmed, formatMoment(confirmedAt)] as const]),
    [words.agreed, `${consent.text} (${formatMoment(consent.at)})`],
    [words.source, consent.source],
  ];
  return safeHtml`<details><summary>${chevron}${words.kept}</summary>
${facts.map(([name, value]) => safeHtml`<p><b>${name}</b><br>${value}</p>\n`)}<p><a href="?download=json">${words.download}</a>. ${words.downloadNote}</p>
</details>`;
}
