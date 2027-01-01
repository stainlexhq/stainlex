/**
 * The variable GitHub sets to the path of the JSON file holding the event payload that started the
 * run (GitHub's default environment variables; not a pinned read, so UNCONFIRMED).
 */
export const eventPathVariable = 'GITHUB_EVENT_PATH';

/**
 * The prefix of the `concurrency` group name the generated workflows use, one group per SDK
 * repository: `<prefix>/<owner>/<repo>`. A stainlex choice, UNCONFIRMED; two runs for the same SDK
 * repository queue instead of racing for the same `generated` and integrated branches (M6 design
 * §3.2.4, "Concurrent runs").
 */
export const sdkRepoConcurrencyGroupPrefix = 'stainlex-sdk-repo';

/**
 * The checkout's commit in git's revision syntax. Build mode diffs from its first parent to the
 * checkout for its computed commit message (F38). On a merge commit that parent is the base branch
 * before the merge, so the whole pull request is described; on a direct push of several commits it
 * is the tip's own parent, so only the tip's change is (a known limitation, a stainlex choice).
 */
export const checkoutRevision = 'HEAD';

/**
 * The fix the `Action/CommitMessageNotComputed` Warning names when the parent side of build mode's
 * diff does not build: the guards on an understated release are F41's break detection and the
 * release PR's title (F38 acceptance 2).
 */
export const commitMessageNotComputedFix =
  'The commit message could not be derived from the SDK model diff, so the release type may be understated: a feature or a breaking change can be released as a patch. Turn on `codeflow.detect_breaking_changes` (F41) so the release pull request detects breaking changes, and check its title before merging it.';

/**
 * The Stainless project branch a build integrates onto the SDK's integrated branch: `branch`'s
 * default in the upstream `build/action.yml` ("Stainless branch to create the build on", default
 * `main`), and the branch the upstream `merge` hard-codes (`src/merge.run.ts`, `branch: "main"`),
 * both at stainless-api/upload-openapi-spec-action@60a7f887, pinned in
 * `test/reference/upload-openapi-spec-action-60a7f887` (platform workflow, pinned read). Any other `branch` names a config
 * branch, built onto `codegen/<B>` → `integrated/<B>` → `<B>` (F37, F40); that reading of
 * `branch` is stainlex's own, UNCONFIRMED.
 */
export const mainProjectBranch = 'main';

/**
 * The inputs build mode uses beyond `sharedModeInputs`; every other honoured input that is set
 * raises `Action/InputNotUsed` (L1, P1). `github_token` opens the conflict review's pull request
 * (task 586-F); the push itself uses the checkout's own git credentials.
 * `multiple_commit_messages` says whether a computed message is the target's own or the one every
 * SDK shares, as it does for `merge`. `branch` names the config branch to build when it is not
 * `mainProjectBranch`. `push_config_branch` is used with such a branch only.
 */
export const buildModeInputs: readonly string[] = [
  'config_path',
  'oas_path',
  'github_token',
  'multiple_commit_messages',
  'branch',
];

/** Why build mode does not use `push_config_branch` on `mainProjectBranch`, for the generic Note's wording. */
export const pushConfigBranchUnusedReason =
  '`push_config_branch` is set but `branch` names no config branch, so it had no effect: a build of main pushes its branches anyway.';

/**
 * The inputs build mode uses under GitLab CI: `github_token` is not one, because the merge request
 * is opened with the `GITLAB_TOKEN` variable alone.
 */
export const gitlabBuildModeInputs: readonly string[] = buildModeInputs.filter(
  (name) => name !== 'github_token',
);

/** Why build mode does not use `github_token` under GitLab CI, for the generic Note's wording. */
export const gitlabBuildUnusedInputReasons: ReadonlyMap<string, string> = new Map([
  [
    'github_token',
    '`github_token` is not used under GitLab CI: the conflict merge request is opened with the GITLAB_TOKEN variable.',
  ],
]);
