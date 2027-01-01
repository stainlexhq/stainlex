import { importReportRules } from '../constants/import-report-rules.constant.js';
import {
  instatusPeopleRules,
  peopleSubjects,
} from '../constants/instatus-people-rules.constant.js';
import { instatusReportRules, replaceRules } from '../constants/instatus-report-rules.constant.js';
import { ImportOutcome } from '../enums/import-outcome.enum.js';
import { ImportSource } from '../enums/import-source.enum.js';
import type { IImportFacts } from '../interfaces/i-import-facts.js';
import type { IImportReportRule } from '../interfaces/i-import-report.js';

/**
 * Lists how each line of a report is made. For Statuspage those are the usual ones; for Instatus its people come first.
 *
 * @param facts - the account, with its service.
 * @returns the rules, in the order in which their lines are read.
 */
export function listReportRules(
  facts: IImportFacts,
): ReadonlyArray<readonly [ImportOutcome, IImportReportRule]> {
  if (facts.source !== ImportSource.instatus) return importReportRules;
  // Why nobody comes over, or nobody is taken out, is said before what else stays there.
  const rules = [
    ...instatusPeopleRules.filter(([outcome]) => outcome === ImportOutcome.left),
    ...replaceRules(
      instatusReportRules,
      instatusPeopleRules.filter(([outcome]) => outcome === ImportOutcome.carried),
    ),
  ];
  return facts.peopleGap !== null
    ? rules.filter(([, { subject }]) => !peopleSubjects.has(subject))
    : rules;
}
