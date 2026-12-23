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
   * Whether its writer declares any check command and its toolchain was found. A preview writer may
   * declare none, and a target whose toolchain is missing is written unchecked
   * (`Toolchain/NotFound` Warning); then no lint or test step ran, so nothing passed.
   */
  hasCheckCommands: boolean;
  /**
   * Under `--integrate`, the branch its build was committed onto: `generated`, or `codegen/<B>`
   * under `--config-branch` (569-W). Absent for a target written to its output path.
   */
  committedBranch?: string;
}
