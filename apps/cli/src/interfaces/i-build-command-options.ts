/**
 * The flags of `stainlex build`, as commander parses them (F42).
 */
export interface IBuildCommandOptions {
  /**
   * Every `--target <target>`, in order: the only enabled targets to build, and with `--integrate`
   * to integrate (D110). Empty when none was given, which builds every enabled target.
   */
  target: string[];
  /** `--skip-tests`: skip each SDK's test step after generation; the type-check still runs. */
  skipTests: boolean;
  /**
   * `--offline`: take each target's check environment only from the cache and install nothing; a
   * cold one fails the target with `Toolchain/EnvironmentUnavailable` (M18 task 1350).
   */
  offline: boolean;
  /**
   * `--skip-unsupported`: leave out each method or model a target cannot write yet, with one
   * `Unsupported/Skipped` Warning each, instead of not building the target (task 1313).
   */
  skipUnsupported: boolean;
  /**
   * `--integrate`: build each target in a scratch directory and commit it onto the `generated`
   * branch of the clone at its output path, instead of replacing the output path (F37).
   */
  integrate: boolean;
  /** `--push`: with `--integrate`, push `generated` to `origin` after each commit, fast-forward only. */
  push: boolean;
  /**
   * `--resume`: with `--integrate`, resume after the conflict review merges; a review still open
   * fails the run instead of pausing it (F37).
   */
  resume: boolean;
  /**
   * `--config-branch <name>`: with `--integrate`, build onto config branch `<name>`'s
   * `codegen/<name>`, `integrated/<name>` and `<name>` instead of `generated` and the integrated
   * branch (F37 branch table, 569-W); absent for the integrated branch.
   */
  configBranch?: string;
}
