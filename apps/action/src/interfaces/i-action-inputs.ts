import type { FailOnThreshold } from '@stainlex/diagnostics';

/**
 * The action's inputs, read from `INPUT_*` (F40). An empty input and an absent one are the same.
 */
export interface IActionInputs {
  /** Every honoured input that was set, by name, in declaration order. */
  values: ReadonlyMap<string, string>;
  /** `fail_on`, as the CLI's `--fail-on` threshold; `error` when unset. */
  failOn: FailOnThreshold;
  /** `guess_config`; `false` when unset. */
  guessConfig: boolean;
  /**
   * `multiple_commit_messages`: one editable commit message per SDK when `true`, one for every SDK
   * when `false`; `null` when unset.
   */
  multipleCommitMessages: boolean | null;
  /**
   * `make_comment`: whether the preview's comment document is written for the comment job to post;
   * `true` when unset (a stainlex choice, UNCONFIRMED: the upstream action documents no default).
   */
  makeComment: boolean;
  /** `push_config_branch`: whether `build` pushes the config branch it built; `false` when unset (D123). */
  pushConfigBranch: boolean;
  /** The hosted-service inputs that were set, each ignored with a Note, in declaration order. */
  ignoredInputs: readonly string[];
}
