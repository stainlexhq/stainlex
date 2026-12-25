import type { IImportPlan } from './i-import-plan.js';
import type { IImportSourceMatch } from './i-import-source-match.js';

/**
 * What the import pipeline planned (M19 design §4.2 steps 1–5): the source it found and the plan,
 * the bootstrap guess already laid under a foreign source's keys.
 */
export interface IImportPipelinePlan {
  /** The source detected, or the one `--from` named. */
  match: IImportSourceMatch;
  /** The plan; nothing has been written. */
  plan: IImportPlan;
}
