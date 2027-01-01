import {
  describePrivatePage,
  importQuestionWords,
  instatusQuestionWords,
} from '../constants/import-report-words.constant.js';
import { ImportOutcome } from '../enums/import-outcome.enum.js';
import { ImportSource } from '../enums/import-source.enum.js';
import type { IImportFacts } from '../interfaces/i-import-facts.js';
import type {
  IImportObstacle,
  IImportQuestion,
  IImportReport,
  IImportReportLine,
  IImportReportRule,
} from '../interfaces/i-import-report.js';
import { isPrivatePage } from './import-facts.function.js';
import type { ImportFactsService } from './import-facts.service.js';
import { toImportSourceNote } from './import-source.function.js';
import { listReportRules } from './report-rules.function.js';

/** The diagnostic of each outcome (appendix 2 §H). */
const codes: Readonly<Record<ImportOutcome, IImportReportLine['code']>> = {
  [ImportOutcome.carried]: null,
  [ImportOutcome.waiting]: 'Status/NotYetHonoured',
  [ImportOutcome.left]: 'Status/ImportIncomplete',
};

/** @returns what becomes of something, before the import and after it. */
function toTexts(
  { doneText, text }: IImportReportRule,
  facts: IImportFacts,
  count: number,
): Pick<IImportReportLine, 'doneText' | 'text'> {
  const planned = text(facts, count);
  return { text: planned, doneText: doneText?.(facts, count) ?? planned };
}

/** @returns what the report says about something that this account has. */
function toPresentLine(
  outcome: ImportOutcome,
  rule: IImportReportRule,
  facts: IImportFacts,
  count: number | null,
): IImportReportLine {
  const names = rule.names?.(facts) ?? [];
  const number = count ?? 0;
  return {
    ...{ subject: rule.subject, outcome, code: codes[outcome], release: rule.release ?? null },
    ...{ count, title: rule.title(number, facts), ...toTexts(rule, facts, number), names },
    unnamedCount: names.length === 0 ? 0 : number - names.length,
  };
}

/** @returns what the report says about one thing. */
function toLine(
  outcome: ImportOutcome,
  rule: IImportReportRule,
  facts: IImportFacts,
): IImportReportLine {
  const count = rule.count?.(facts) ?? null;
  if (count !== 0) return toPresentLine(outcome, rule, facts, count);
  return {
    ...{ subject: rule.subject, outcome, code: null, release: rule.release ?? null, count },
    ...{ title: rule.title(0, facts), text: '', doneText: '', names: [], unnamedCount: 0 },
  };
}

/** @returns the question about people who may have been added without being asked; `null` without any, since then nothing is open. */
function toQuestion(facts: IImportFacts): IImportQuestion | null {
  const count = facts.arrivals.oldCount;
  const { text, title } =
    facts.source === ImportSource.instatus ? instatusQuestionWords : importQuestionWords;
  const { known, refreshed } = facts.arrivals.counts;
  return count === 0 ? null : { count, title: title(count, known + refreshed > 0), text };
}

/** @returns why the account cannot be imported: what only some people may read would be there for everybody. */
function toObstacle({ page, source }: IImportFacts): IImportObstacle | null {
  return isPrivatePage(page) ? describePrivatePage(source) : null;
}

/**
 * Says what an import will do before it does anything (F50, design part 3 §13): what comes over, what waits for a later release and
 * what stays at the old service, each with the reason, and the one question it may have.
 *
 * @remarks
 * It only reads. The screen and the command show the same report. It holds names that somebody typed there, and nobody's
 * address.
 */
export class ImportPreviewService {
  /** @param facts - counts what was read. */
  constructor(private readonly facts: Pick<ImportFactsService, 'readFacts'>) {}

  /**
   * Makes the report.
   *
   * @param importId - the import.
   * @returns the report; `null` when there is no such import, or not everything has been read.
   */
  async createReport(importId: string): Promise<IImportReport | null> {
    const facts = await this.facts.readFacts(importId);
    if (facts === null) return null;
    return {
      ...{ ...toImportSourceNote(facts.source), importId, pageName: facts.page.name },
      lines: listReportRules(facts).map(([outcome, rule]) => toLine(outcome, rule, facts)),
      ...(facts.peopleGap === null ? {} : { peopleGap: facts.peopleGap }),
      question: toQuestion(facts),
      obstacle: toObstacle(facts),
    };
  }
}
