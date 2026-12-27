import type { DiagnosticCollector } from '@stainlex/diagnostics';

import type { IImportPlan } from './i-import-plan.js';

/**
 * What applying an import plan needs (M19 design §4.2 step 6).
 */
export interface IImportPlanApplyRequest {
  /** The directory `init` or `migrate --write` runs in, absolute. */
  startDirectory: string;
  /** The plan, already checked to load. */
  plan: IImportPlan;
  /** Whether `--allow-dirty` was passed. */
  isDirtyAllowed: boolean;
  /** The import's findings: with any Error the sources are kept (design §3.3). */
  collector: DiagnosticCollector;
}
