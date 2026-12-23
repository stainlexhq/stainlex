import type { IDiagnostic } from '@stainlex/diagnostics';

import type { IAppliedPatch } from './i-applied-patch.js';
import type { ISkippedMember } from './i-skipped-member.js';
import type { ITargetsOutcome } from './i-targets-outcome.js';

/**
 * How a build or a lint ended.
 *
 * @remarks
 * The target fields come from {@link ITargetsOutcome}: empty for `lint`, and for a run that stopped
 * before the write-targets stage.
 */
export interface IBuildOutcome extends ITargetsOutcome {
  /** Every finding of the run, in the collector's deterministic order (F4). */
  diagnostics: readonly IDiagnostic[];
  /**
   * Whether the run failed: a diagnostic at or above `--fail-on`, a Fatal, a failed lint or test
   * step, or a deliberate failure in `error`. The CLI exits `1` when it is `true`, or the error's
   * own exit code when there is one.
   */
  isFailing: boolean;
  /**
   * The methods and models `build --skip-unsupported` left out of a written target, target by
   * target (design v1 §4.4, task 1313); absent from an outcome no SDK-model stage reported on,
   * which a front end reads as none.
   */
  skippedMembers?: readonly ISkippedMember[];
  /**
   * The patches `lint --fix` applied to the config before this outcome's run, in the order they were
   * applied (task 1365); absent from any other outcome, which a front end reads as none.
   */
  appliedPatches?: readonly IAppliedPatch[];
}
