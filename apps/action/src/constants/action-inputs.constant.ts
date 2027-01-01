// No runtime import: `tools/generate-action-metadata.mjs` loads this file with Node's type stripping
// before anything is built, so only an erasable `import type` may appear here.
import type { IActionInputDefinition } from '../interfaces/i-action-input-definition.js';

/**
 * The action inputs stainlex honours, under the names of the upload action they replace, so an
 * existing workflow needs only its `uses:` line changed (F40; raw 06 §16; platform workflow,
 * "Subaction"). The hosted-service inputs it ignores are `hostedServiceActionInputs` in
 * `@stainlex/repo`, the one file allowed to spell them (P8).
 *
 * @remarks
 * Only `fail_on` (`error`) and `branch` (`main`) have a documented default; every other input
 * declares none rather than an invented one. The upstream list was read from its README summary,
 * not its `action.yml` (platform workflow, open items), so the full set is UNCONFIRMED.
 */
export const honouredActionInputs: readonly IActionInputDefinition[] = [
  { name: 'oas_path', description: 'Path to the OpenAPI spec.', defaultValue: null },
  {
    name: 'spec_url',
    description:
      'URL of the OpenAPI spec that the sync mode fetches. Stainlex-only: the upload action has no such input.',
    defaultValue: null,
  },
  { name: 'config_path', description: 'Path to the stainlex.yml config.', defaultValue: null },
  {
    name: 'cli_path',
    description:
      "Checkout of the generated CLI's repository, which the release mode of its Go SDK raises to each new version. Stainlex-only: the upload action has no such input.",
    defaultValue: null,
  },
  {
    name: 'commit_message',
    description: 'Commit message for the generated SDK commit.',
    defaultValue: null,
  },
  {
    name: 'guess_config',
    description: 'Draft a config. Without the assist plugin, the existing config is used.',
    defaultValue: null,
  },
  {
    name: 'fail_on',
    description: 'Lowest severity that fails the job: never, note, warning, error or fatal.',
    defaultValue: 'error',
  },
  {
    name: 'make_comment',
    description: 'Post the preview comment on the pull request.',
    defaultValue: null,
  },
  {
    name: 'multiple_commit_messages',
    description: 'One editable commit message per SDK in the preview comment.',
    defaultValue: null,
  },
  {
    name: 'github_token',
    description:
      'Token for the pull request comment, and for the pull request build mode opens when its integration conflicts. Build mode pushes with the git credentials of the checkout.',
    defaultValue: null,
  },
  {
    name: 'preview_comment_author',
    description:
      'Login the preview comment is written as, github-actions[bot] when unset: the comment, push and merge modes trust only a marked comment this login wrote. Set it to the same login in both generated workflows when github_token is not the workflow token. Stainlex-only: the upload action has no such input.',
    defaultValue: null,
  },
  {
    name: 'branch',
    description:
      'Branch the build runs for: main integrates onto the SDK integrated branch; any other name is built as that config branch, which build mode does not push unless push_config_branch is true.',
    defaultValue: 'main',
  },
  {
    name: 'push_config_branch',
    description:
      'true to push the config branch that build mode built, so that a later merge run on another runner finds it: the branches codegen/<branch>, integrated/<branch> and <branch> of each SDK repository, fast-forward only. Off when unset. Needs git credentials in each SDK checkout that may write its contents, and no other right. A branch that no build pushed, the release branch and the default branch are refused; a protected branch is refused by the forge. Stainlex-only: the upload action has no such input.',
    defaultValue: null,
  },
  {
    name: 'merge_branch',
    description:
      "Config branch whose own custom code merge mode copies onto each SDK integrated branch after the merged build is integrated, vetted with the target's type check.",
    defaultValue: null,
  },
  {
    name: 'base_revision',
    description: 'Revision a preview compares against.',
    defaultValue: null,
  },
  { name: 'base_branch', description: 'Branch a preview compares against.', defaultValue: null },
  { name: 'default_branch', description: 'The repository default branch.', defaultValue: null },
  { name: 'output_dir', description: 'Where build outputs are written.', defaultValue: null },
  {
    name: 'documented_spec_path',
    description: 'Where the spec decorated with code samples is written.',
    defaultValue: null,
  },
  { name: 'log_level', description: 'How much the action logs.', defaultValue: null },
];

/**
 * The action outputs (F40; platform workflow, "Outputs"). The upstream format is not a public API,
 * so stainlex writes its own per-target result, commit and artefact location.
 */
export const actionOutputs: readonly IActionInputDefinition[] = [
  {
    name: 'outcomes',
    description: 'Per target: result, commit and artefact location.',
    defaultValue: null,
  },
  {
    name: 'base_outcomes',
    description: 'The same, for the base of a preview.',
    defaultValue: null,
  },
  { name: 'documented_spec_path', description: 'Path of the decorated spec.', defaultValue: null },
];

/**
 * The inputs every mode uses: `fail_on` is judged by the program and `guess_config` has its own
 * Note, so neither is reported as unused. Each mode adds its own list (`buildModeInputs`,
 * `previewModeInputs`), and every other honoured input that is set raises `Action/InputNotUsed`
 * (P1).
 */
export const sharedModeInputs: readonly string[] = ['fail_on', 'guess_config'];
