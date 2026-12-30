import type { DiagnosticCollector, ISuppressionRule } from '@stainlex/diagnostics';
import type { ISdkModel } from '@stainlex/sdk-model';

import type { BuildStage } from '../enums/build-stage.enum.js';
import type { IBuildLoaded } from './i-build-loaded.js';
import type { IRelativePathScope } from './i-relative-path-scope.js';
import type { ISkippedMember } from './i-skipped-member.js';

/**
 * The state one run carries from stage to stage.
 */
export interface IBuildRun {
  /** Gathers the run's findings. */
  collector: DiagnosticCollector;
  /** The `diagnostics.ignored` rules, filled once the config is validated. */
  suppressionRules: ISuppressionRule[];
  /** The last stage the run was asked to reach. */
  lastStage: BuildStage;
  /**
   * What every path the run reports is made relative to, and the paths its messages may name:
   * from the start directory until discovery returns, then from the workspace.
   */
  pathScope: IRelativePathScope;
  /**
   * The local files the run has read or tried to read so far, absolute and POSIX: the workspace
   * file and the config once discovery returns, then each spec file as the loader reaches it, a
   * missing or broken `$ref` target included.
   */
  inputPaths: string[];
  /**
   * The discovered config file, absolute and POSIX, or `null` until discovery returns: the one file
   * `lint --fix` may write.
   */
  configPath: string | null;
  /** Whether `inputPaths` is complete: discovery returned and the spec load returned. */
  areInputPathsComplete: boolean;
  /** What the source stages had loaded so far, or `null` until the config is read: what `migrate` reports. */
  loaded: IBuildLoaded | null;
  /**
   * The SDK model, or `null` until the run builds it: what `buildWithModel` returns beside the
   * outcome, and what `inspectModel` returns from a run that stops at the model.
   */
  model: ISdkModel | null;
  /**
   * The members `build --skip-unsupported` left out of a written target (task 1313), empty until the
   * SDK-model stage reports them: what the outcome's `skippedMembers` lists.
   */
  skippedMembers: readonly ISkippedMember[];
  /**
   * The broken references of the spec that nothing generated reads (D240), empty until the SDK model is
   * built: what the mock spec leaves out.
   */
  unusedBrokenReferences: readonly string[];
}
