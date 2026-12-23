import type { ISkippedMember } from './i-skipped-member.js';
import type { ITargetModel } from './i-target-model.js';

/**
 * What the SDK-model stage found about each enabled target's writer
 * (`TargetBuildService.reportUnwritableShapes`).
 */
export interface IUnwritableShapeReport {
  /**
   * The targets with a shape they cannot write yet, or a config error, in registry order: they
   * are not written.
   */
  blockedTargets: string[];
  /** The model each other target writes, in registry order. */
  targetModels: ITargetModel[];
  /** The members `--skip-unsupported` left out of a written target, target by target. */
  skippedMembers: ISkippedMember[];
}
