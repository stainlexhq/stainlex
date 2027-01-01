import { importPath } from '../constants/import-rules.constant.js';
import { importScreenWords as words } from '../constants/import-screen-words.constant.js';
import type { OldSubscriberChoice } from '../enums/old-subscriber-choice.enum.js';
import type { IImportQuestion, IImportReport } from '../interfaces/i-import-report.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import type { AdminFormService } from './admin-form.service.js';
import { renderMessage } from './admin-message.function.js';
import { renderImportLines } from './import-lines.function.js';
import { readImportSource } from './import-source.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/**
 * Draws the report of an import (F50, design appendix §D, screen 11): what comes over, what waits, what stays, and beside it the
 * one button, with a question only when there is one.
 */
export class ImportPreviewContentService {
  /** @param forms - draws the form. */
  constructor(private readonly forms: AdminFormService) {}

  /**
   * Draws everything under the heading.
   *
   * @param report - the report.
   * @param member - who looks: an owner.
   * @param choice - what was answered; `null` while nothing was.
   * @param error - what is wrong with the answer that was sent.
   * @returns the content. An account that cannot be imported has the reason in place of the form.
   */
  renderContent(
    report: IImportReport,
    member: ISignedInMember,
    choice: OldSubscriberChoice | null = null,
    error?: string,
  ): SafeHtml {
    const { lines, obstacle } = report;
    const lists = safeHtml`<div class="stack">${renderImportLines(lines, words.carried, readImportSource(report))}</div>`;
    // The reason comes first: on a phone the form is below all the lists.
    return obstacle === null
      ? safeHtml`<div class="columns">${lists}
<div class="stack">${this.renderForm(report, member, choice, error)}</div></div>`
      : safeHtml`${renderMessage({ tone: 'bad', isQuiet: true, ...obstacle })}${lists}`;
  }

  private renderForm(
    { importId, question }: IImportReport,
    member: ISignedInMember,
    choice: OldSubscriberChoice | null,
    error: string | undefined,
  ): SafeHtml {
    const { button, consequence, title } = words.apply;
    return this.forms.renderForm({
      ...{ path: importPath, member, title, consequence, buttonLabel: button },
      // Another window may have read another page since: then this one is not what its reader agrees to.
      hiddenFields: new Map([
        ['action', 'apply'],
        ['importId', importId],
      ]),
      sections: question === null ? [] : [this.renderQuestion(question, choice, error)],
    });
  }

  private renderQuestion(
    { text, title }: IImportQuestion,
    choice: OldSubscriberChoice | null,
    error: string | undefined,
  ): SafeHtml {
    const { choices, question } = words.apply;
    const segments = this.forms.renderSegments({
      ...{ name: 'oldSubscribers', label: question, chosen: choice === null ? [] : [choice] },
      options: Object.entries(choices).map(([value, label]) => ({ value, label })),
      ...(error === undefined ? {} : { error }),
    });
    return safeHtml`<div class="small"><p><b>${title}</b></p><p class="muted">${text}</p></div>${segments}`;
  }
}
