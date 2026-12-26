import type { ISdkModel } from '@stainlex/sdk-model';

import type { ISelectedTarget } from './i-selected-target.js';

/**
 * One prepared target to check: what its checks run against and under which options.
 */
export interface ITargetCheckRequest {
  /** The target being checked, with its writer. */
  selectedTarget: ISelectedTarget;
  /** The SDK model, which the check-only configs and the README units read. */
  model: ISdkModel;
  /** The prepared SDK directory. */
  sdkPath: string;
  /**
   * The spec the mock server serves while the test step runs, or `null` for a target with no
   * language profile, which writes no mock spec.
   */
  mockSpecPath: string | null;
  /** The README the target ships, whose blocks are type-checked, or `null` when it has none. */
  readmeContent: string | null;
  /** Whether the test step is skipped (`--skip-tests`); the lint step still runs. */
  isTestStepSkipped: boolean;
  /** Whether a target's own project check is skipped (`ITargetBuildInputs.isProjectCheckSkipped`). */
  isProjectCheckSkipped?: boolean;
  /** Whether the package beside the SDK is not checked (`ITargetBuildInputs.isWorkspaceCheckSkipped`). */
  isWorkspaceCheckSkipped?: boolean;
  /**
   * Whether `build --offline` is on: a check environment is taken only from the cache, and a cold one
   * fails the target (M18 task 1350).
   */
  isOffline: boolean;
  /**
   * The targets it is built on that this run does not build, so its checks read the output of an earlier
   * run; absent when there is none.
   */
  earlierDependencies?: readonly string[];
  /**
   * Finds the output path of a target this one is built on, for its check-only configs (M8 task
   * 733): `ICheckConfigContext.resolveDependencyOutputPath`.
   *
   * @param target - the dependency's target, for example `go`.
   * @returns its output path.
   * @throws MissingOutputPathException when the dependency has none.
   */
  resolveDependencyOutputPath(target: string): string;
}
