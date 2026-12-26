import type { ISdkModel } from '@stainlex/sdk-model';
import type {
  BaselineCompileCheckService,
  BreakingClassifierService,
  IScratchConfigBuilder,
  ISurfaceReader,
} from '@stainlex/surface';
import type { IToolCommand, ITargetWriter } from '@stainlex/writer-kit';

import type { PythonCheckEnvironmentService } from '../services/python-check-environment.service.js';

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
  /** Prepares the Python check environment the baseline check runs on. */
  pythonCheckEnvironmentService: Pick<PythonCheckEnvironmentService, 'prepare'>;
  /** The registered writers, whose check commands say which target needs a check environment. */
  writers: readonly ITargetWriter[];
  /**
   * Lists a target's type-check commands for the baseline compile check.
   *
   * @param target - the target.
   * @param model - the head build's SDK model.
   * @returns the commands; none for a target that has none.
   */
  resolveCheckCommands(target: string, model: ISdkModel): readonly IToolCommand[];
  /**
   * Builds a target's check-only config files for one side's model, or returns `null` when the
   * target has no writer: what the baseline check's type check reads to find its toolchain. Called
   * with the head build's model for the head's run and the base build's for the baseline's own run.
   */
  createConfigBuilder(target: string, model: ISdkModel): IScratchConfigBuilder | null;
}
