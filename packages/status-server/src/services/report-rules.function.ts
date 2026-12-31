import { importReportRules } from '../constants/import-report-rules.constant.js';
import {
  instatusPeopleRules,
  isPeopleRefused,
  peopleSubjects,
} from '../constants/instatus-people-rules.constant.js';
import type { ImportOutcome } from '../enums/import-outcome.enum.js';
import { ImportSource } from '../enums/import-source.enum.js';
import type { IImportFacts } from '../interfaces/i-import-facts.js';
import type { IImportReportRule } from '../interfaces/i-import-report.js';

/**
 * Lists how each line of a report is made. For Statuspage those are the usual ones.
 *
 * @param facts - the account, with its service.
 * @returns the rules, in the order in which their lines are read.
 */
export function listReportRules(
  facts: IImportFacts,
): ReadonlyArray<readonly [ImportOutcome, IImportReportRule]> {
  if (facts.source !== ImportSource.instatus) return importReportRules;
  const own = new Set(instatusPeopleRules.map(([, { subject }]) => subject));
  const rules = [
    ...instatusPeopleRules,
    ...importReportRules.filter(([, { subject }]) => !own.has(subject)),
  ];
  return isPeopleRefused(facts)
    ? rules.filter(([, { subject }]) => !peopleSubjects.has(subject))
    : rules;
}
