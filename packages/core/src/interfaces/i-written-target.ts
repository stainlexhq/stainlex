import type { IOwnedTargetOutput } from './i-owned-target-output.js';

/**
 * One target the build wrote: its lint and test steps passed, or it declares none, and its files
 * replaced its output path. Under `writtenFailedTargets` its check failed after that.
 */
export interface IWrittenTarget {
  /** The target name, for example `typescript`. */
  target: string;
  /**
   * The directory it was written to, POSIX: absolute as the target build reports it, relative to
   * the workspace root in a run's outcome (ruling T2a).
   */
  outputPath: string;
  /** How many files the output path now holds. */
  fileCount: number;
  /**
   * Whether its writer declares any check command and its checks ran. A preview writer may declare
   * none, and a target whose toolchain or check environment could not be had is written unchecked
   * (`uncheckedReason`); then no lint or test step ran, so nothing passed.
   */
  hasCheckCommands: boolean;
  /**
   * Why its declared checks were not run, such as `uv was not found`, with a `Toolchain/NotFound` or
   * `Toolchain/EnvironmentUnavailable` Warning raised (H-17 (a)); `null` when they ran or it declares
   * none.
   */
  uncheckedReason: string | null;
  /** Whether its lint step ran and its test step did not, because of `--skip-tests`; absent when it did not. */
  areTestsSkipped?: boolean;
  /**
   * What its own project check looked at, such as `the site was built and checked`, for the build summary; absent
   * for a target with check commands, whose summary says which steps passed.
   */
  checkedSummary?: string;
  /**
   * What the summary says of the package beside the SDK, such as the MCP server, when its check did not pass; absent
   * when it passed or there is none (`ITargetCheckResult.packageCheckNote`).
   */
  packageCheckNote?: string;
  /**
   * What it wrote into the user's own tree, for a target with owned paths, so the generated commit
   * protects the scaffold (M20 task 1543); `null` for an SDK target.
   */
  ownedOutput: IOwnedTargetOutput | null;
  /**
   * Under `--integrate`, the branch its build was committed onto: `generated`, or `codegen/<B>`
   * under `--config-branch` (569-W). Absent for a target written to its output path.
   */
  committedBranch?: string;
}
