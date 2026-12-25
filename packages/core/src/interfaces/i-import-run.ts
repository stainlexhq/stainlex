import type {
  IImportPipelinePlan,
  IImportPlanApplyResult,
  IPlannedFileWrite,
} from '@stainlex/migrate';

/**
 * One import through the pipeline (M19 design §4.2): what it planned, and what applying it did.
 */
export interface IImportRun extends IImportPipelinePlan {
  /** The files the plan writes, listed before any was, so a preview and an apply name the same ones. */
  writes: readonly IPlannedFileWrite[];
  /**
   * What the apply step did, or `null` when nothing was applied: a `migrate` preview, or a planned
   * config that did not load beside an Error in the import's findings.
   */
  applied: IImportPlanApplyResult | null;
}
