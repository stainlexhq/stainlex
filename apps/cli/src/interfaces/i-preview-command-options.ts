/**
 * The flags of `stainlex preview`, as commander parses them (F40, F42).
 */
export interface IPreviewCommandOptions {
  /** `--base <rev>`: the revision built as the baseline; absent for the merge base of `HEAD` and the release branch. */
  base?: string;
  /** `--watch`: preview again after every settled change to the config and spec files. */
  watch: boolean;
  /** `--skip-unsupported`: build both sides leaving out what a target cannot write yet (task 1313). */
  skipUnsupported: boolean;
}
