import type { ISdkModel } from '@stainlex/sdk-model';
import type {
  BaselineCompileCheckService,
  BreakingClassifierService,
  IScratchConfigBuilder,
  ISurfaceReader,
} from '@stainlex/surface';
import type { IToolCommand } from '@stainlex/writer-kit';

/**
 * The collaborators of `DiffSurfaceService`, grouped so the constructor stays within the parameter
 * cap.
 */
export interface IDiffSurfaceParts {
  /** One reader per target that has a surface reader. */
  readers: readonly ISurfaceReader[];
  /** Judges each change with its target's rules. */
  breakingClassifierService: BreakingClassifierService;
  /** Lays baseline tests over the head build and type-checks them. */
  baselineCompileCheckService: BaselineCompileCheckService;
  /** Each target's type-check commands for the baseline compile check. */
  checkCommandsByTarget: ReadonlyMap<string, readonly IToolCommand[]>;
  /**
   * Builds a target's check-only config files for one side's model, or returns `null` when the
   * target has no writer: what the baseline check's type check reads to find its toolchain. Called
   * with the head build's model for the head's run and the base build's for the baseline's own run.
   */
  createConfigBuilder(target: string, model: ISdkModel): IScratchConfigBuilder | null;
}
