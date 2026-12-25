import type { IImportPipelinePlan, IImportPlanApplyResult } from '@stainlex/migrate';

/**
 * One import through the pipeline (M19 design §4.2): what it planned, and what applying it did.
 */
export interface IImportRun extends IImportPipelinePlan {
  /**
   * What the apply step did, or `null` when nothing was applied: a `migrate` preview, or a planned
   * config that did not load beside an Error in the import's findings.
   */
  applied: IImportPlanApplyResult | null;
}
