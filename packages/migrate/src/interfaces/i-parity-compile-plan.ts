import type {
  IBaselineCommandScopeResolver,
  ICheckEnvironment,
  IScratchConfigBuilder,
} from '@stainlex/surface';
import type { IToolCommand } from '@stainlex/writer-kit';

/**
 * How check 1's compile step type-checks the baseline's tests: a suite's own compile commands
 * (Python, Go), or the new SDK's writer check (TypeScript).
 */
export interface IParityCompilePlan {
  /** The type-check commands: the suite's, or the writer's lint step. */
  readonly checkCommands: readonly IToolCommand[];
  /** The writer's check-only configs for TypeScript; `null` for a suite's own commands. */
  readonly buildConfigFiles: IScratchConfigBuilder | null;
  /** What points each tree's check at its own SDK (Python); absent when none is needed. */
  readonly commandScope?: IBaselineCommandScopeResolver;
  /** The Python check environment the commands run on, instead of tools on `PATH`; absent for a target with none. */
  readonly checkEnvironment?: ICheckEnvironment;
}
