import { ImportOutcome } from '../enums/import-outcome.enum.js';
import type { IImportReportRule } from '../interfaces/i-import-report.js';
import { importCarriedRules } from './import-carried-rules.constant.js';
import { importLeftRules } from './import-left-rules.constant.js';
import { importWaitingRules } from './import-waiting-rules.constant.js';

/** @returns each rule with what becomes of its subject. */
function pairWith(
  outcome: ImportOutcome,
  rules: readonly IImportReportRule[],
): Array<readonly [ImportOutcome, IImportReportRule]> {
  return rules.map((rule) => [outcome, rule] as const);
}

/** Every line of the report, in the order in which they are read: one for each subject. */
export const importReportRules: ReadonlyArray<readonly [ImportOutcome, IImportReportRule]> = [
  ...pairWith(ImportOutcome.carried, importCarriedRules),
  ...pairWith(ImportOutcome.waiting, importWaitingRules),
  ...pairWith(ImportOutcome.left, importLeftRules),
];
