import type { TargetCheckOutcome } from '../enums/target-check-outcome.enum.js';

/**
 * How one prepared target's checks ended, and why they did not run when they did not.
 */
export interface ITargetCheckResult {
  /** `passed` and `notChecked` targets are written; a `failed` one is not. */
  outcome: TargetCheckOutcome;
  /**
   * Why the declared checks were not run, such as `uv was not found`, with a Warning raised, when
   * `outcome` is `notChecked`; otherwise `null`. The build summary prints it (M18 task 1350).
   */
  uncheckedReason: string | null;
  /** What a target's own project check looked at (`IProjectCheckResult.checkedSummary`); absent for check commands. */
  checkedSummary?: string;
  /**
   * What the summary says of the package beside the SDK when its check did not pass, such as `the MCP server failed its
   * check`; absent when it passed or there is none (`CheckWorkspaceService`).
   */
  packageCheckNote?: string;
}
