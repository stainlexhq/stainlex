import { joinWords } from '../constants/import-report-words.constant.js';
import { importPath } from '../constants/import-rules.constant.js';
import { importScreenWords as words } from '../constants/import-screen-words.constant.js';
import { ImportOutcome } from '../enums/import-outcome.enum.js';
import type { OldSubscriberChoice } from '../enums/old-subscriber-choice.enum.js';
import type {
  IImportQuestion,
  IImportReport,
  IImportReportLine,
} from '../interfaces/i-import-report.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import type { AdminFormService } from './admin-form.service.js';
import { renderIcon } from './admin-icon.function.js';
import { renderMessage } from './admin-message.function.js';
import { renderPanel } from './incident-facts.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/** @returns the names of a line in a few words, such as `Batch exports, Search and 3 more`. */
function describeNames({ names, unnamedCount }: IImportReportLine): string {
  const rest = unnamedCount === 0 ? [] : [words.unnamed(unnamedCount)];
  return joinWords([...names, ...rest]);
}

/** @returns one thing: what it is, the first of them by name, what becomes of it, and the release it waits for. */
function renderLine(line: IImportReportLine): SafeHtml {
  const { names, release, text, title } = line;
  const named = names.length === 0 ? '' : safeHtml`<p>${describeNames(line)}</p>`;
  const mark =
    release === null
      ? ''
      : safeHtml`<span class="state state-scheduled">${renderIcon('scheduled')}${words.release(release)}</span>`;
  return safeHtml`<li class="row-long"><div><span class="row-title">${title}</span>${named}<p>${text}</p></div>${mark}</li>
`;
}

/** @returns the lines as a list. */
function renderLines(lines: readonly IImportReportLine[]): SafeHtml {
  return safeHtml`<ul class="rows">${lines.map(renderLine)}</ul>`;
}

/** @returns a panel with some lines; nothing without any. */
function renderLinePanel(title: string, lines: readonly IImportReportLine[]): SafeHtml | string {
  return lines.length === 0 ? '' : renderPanel(title, renderLines(lines));
}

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
    const present = lines.filter(({ count }) => count !== 0);
    const isNever = ({ count, outcome }: IImportReportLine): boolean =>
      count === null && outcome !== ImportOutcome.carried;
    const listThose = (outcome: ImportOutcome): IImportReportLine[] =>
      present.filter((line) => line.outcome === outcome && !isNever(line));
    const lists = safeHtml`<div class="stack">${renderLinePanel(words.carried, listThose(ImportOutcome.carried))}
${renderLinePanel(words.waiting, listThose(ImportOutcome.waiting))}
${renderLinePanel(words.left, listThose(ImportOutcome.left))}
<details class="panel form-fold"><summary class="panel-header"><h2 class="panel-title">${words.never}</h2>${renderIcon('chevron')}</summary>
${renderLines(present.filter(isNever))}</details></div>`;
    // The reason comes first: on a phone the form is below all the lists.
    return obstacle === null
      ? safeHtml`<div class="columns">${lists}
<div class="stack">${this.renderForm(report.question, member, choice, error)}</div></div>`
      : safeHtml`${renderMessage({ tone: 'bad', isQuiet: true, ...obstacle })}${lists}`;
  }

  private renderForm(
    question: IImportQuestion | null,
    member: ISignedInMember,
    choice: OldSubscriberChoice | null,
    error: string | undefined,
  ): SafeHtml {
    const { button, consequence, title } = words.apply;
    return this.forms.renderForm({
      ...{ path: importPath, member, title, consequence, buttonLabel: button },
      hiddenFields: new Map([['action', 'apply']]),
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
