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
  /**
   * Whether `build --offline` is on: a check environment is taken only from the cache, and a cold one
   * fails the target (M18 task 1350).
   */
  isOffline: boolean;
}
