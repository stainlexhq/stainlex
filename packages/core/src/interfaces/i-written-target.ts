/**
 * One target the build wrote: its lint and test steps passed, or it declares none, and its files
 * replaced its output path.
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
  /**
   * The scaffold files its writer produces (M20 D222), written now or kept because they or an
   * equivalent exist, POSIX and relative to its output path, in path order. Under `--integrate`
   * the generated commit protects each one after its first commit (M20 task 1543). Empty for an SDK
   * target.
   */
  scaffoldPaths: readonly string[];
  /**
   * Under `--integrate`, the branch its build was committed onto: `generated`, or `codegen/<B>`
   * under `--config-branch` (569-W). Absent for a target written to its output path.
   */
  committedBranch?: string;
}
