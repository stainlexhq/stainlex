// Renders the generated workflows (F40 "Safety" and "Merge"; M6 design §3.2.9; task 589), which
// `generate-action-metadata.mjs` writes under `dist/workflows/`. Each event has exactly one owning
// workflow, so no two stainlex modes ever run on the same event.
//
// - `stainlex-preview.yml` runs on `pull_request` (`opened`, `synchronize`, `reopened`) with
//   `contents: read` and names no secret. It checks out the pull request, runs the `preview`
//   sub-action, and uploads the comment document as its own artefact and the packed SDKs as another,
//   even when the preview failed `fail_on`, because a breaking change is when the comment matters
//   most. Under `make_comment: false` there is no document, so nothing is uploaded for it.
// - `stainlex-preview-comment.yml` runs on `workflow_run` when that workflow completes, only for a run
//   a `pull_request` started. A probe step asks whether that run uploaded the comment artefact
//   (`actions/list-workflow-run-artifacts`, filtered by `name`); only when it did does the job
//   download that artefact alone into the runner's temporary directory and run the `comment`
//   sub-action, which validates the document and posts it. So `make_comment: false` posts nothing
//   and stays green, while a download that fails stays red. The job has no checkout and no `run:`
//   step, and the probe's script reads the run id from the event payload, never from an expression,
//   so the pull request's code and text are never run.
// - `stainlex-push.yml` runs on `push` to the base branch (`branch`'s default) and runs the `push`
//   sub-action, which runs `merge` when the push brought one merged pull request with the action's
//   own preview comment, as its tip, and `build` otherwise. It checks out the pushed commit with its
//   first parent (`fetch-depth: 2`), which `merge` and `build` diff against for a computed commit
//   message. Its `concurrency` group is one per SDK repository and branch, with
//   `cancel-in-progress: false` and `queue: max`, so that pushes are meant to wait their turn
//   rather than race for the same branches. Without `queue: max` a group holds one pending run and
//   a newer one cancels it, losing that push's merge (reviewer's unpinned source: GitHub changelog
//   2026-05-07, "concurrency groups now allow larger queues"; UNCONFIRMED, as are `queue: max`'s
//   ceiling and the order it runs in). `contents: write` lets the pipeline push when the SDK
//   branches live in this repository; pushing to a separate SDK repository needs a token with
//   access to it (UNCONFIRMED).
// - `stainlex-spec-sync.yml` runs `sync` every hour (task 592): the committed template, with the action's tag.
// - Both the comment and the push workflow pass `preview_comment_author` from one entry, so the login
//   that writes the comment and the login push mode trusts can only be changed together. It is
//   rendered explicitly, though it equals the input's default, so a user who swaps the token sees it.
// - The preview and push jobs install the check toolchain (`check-toolchain.mjs`, M6 task 596) before
//   the action step, because their modes run the TypeScript lint and test steps and a runner has no
//   `node_modules` beside the action. The comment job runs no check, so it installs nothing.
// - The same two jobs set up uv, Python and Go, with the release workflow's own steps: a Python or Go SDK
//   cannot be built, checked or packed without them, and an image may hold none of them or another version.
// - The preview checks out no SDK repository, so it needs no secret and works for a fork: what it packs,
//   the Go module included, goes into the CI artefact. The push job does check the SDK repository out, at
//   the target's output path, because `push` commits onto its branches. The file shows the step once,
//   for one SDK; a token of the user's own is needed, since `GITHUB_TOKEN` reaches one repository only.
//
// The event payload fields the action reads, and the two REST operations named above, are from the
// pinned REST description (`github/rest-api-description` at `e4d3628f`). Everything below about how
// GitHub runs these files is UNCONFIRMED, not a pinned read of GitHub's docs: the `permissions` keys
// and that they cap the `GITHUB_TOKEN`; that a `pull_request` run from a fork gets a read-only token
// and no secrets; that a `workflow_run` workflow runs from the default branch with a token that can
// write; the `pull_request` activity types; the `push.branches`, `workflow_run.workflows` and `types`
// filters; `concurrency`, `cancel-in-progress` and `queue`; `github.ref_name`; how soon after a push
// GitHub associates a merge commit with its pull request (a run that looks before then builds);
// the `actions/checkout`, `actions/upload-artifact`, `actions/download-artifact` and
// `actions/github-script` versions and inputs (`persist-credentials`, `fetch-depth`,
// `if-no-files-found`, `run-id`, `github-token`, `script`), and github-script's `github`,
// `context` and `core`; step `id`s and `steps.<id>.outputs`; `actions: read` being what a
// cross-run listing and download need; `pull-requests: write` being enough to comment;
// `runner.temp`; and `cancelled()`. A fork's pull request can add its own workflow named
// `stainlex preview`, which also starts the comment workflow: harmless, because the document is
// untrusted either way and `comment`'s validation is the only gate.

import { readFileSync } from 'node:fs';

import { honouredActionInputs } from '../src/constants/action-inputs.constant.ts';
import { sdkRepoConcurrencyGroupPrefix } from '../src/constants/build-mode.constant.ts';
import { previewCommentAuthor } from '../src/constants/comment-mode.constant.ts';
import {
  defaultPreviewDirectoryName,
  previewArtefactsDirectoryName,
  previewCommentFileName,
} from '../src/constants/preview-comment.constant.ts';
import {
  previewCommentArtefactName,
  previewCommentWorkflowName,
  previewCommentWorkflowPath,
  previewPackagesArtefactName,
  previewWorkflowName,
  previewWorkflowPath,
} from '../src/constants/preview-workflow.constant.ts';
import { pushWorkflowName, pushWorkflowPath } from '../src/constants/push-workflow.constant.ts';
import { syncWorkflowPath } from '../src/constants/sync-mode.constant.ts';
import { renderToolchainInstallStep } from './check-toolchain.mjs';
import { fillActionTag, renderActionReference } from './published-action.mjs';
import { languageToolchainSteps } from './render-release-workflow.mjs';

/** The spec sync workflow, a committed template. */
const syncWorkflowTemplate = fillActionTag(
  readFileSync(new URL('../templates/sync-workflow.yml', import.meta.url), 'utf8'),
);

/** Where the comment job downloads the document: a fresh directory outside the workspace. */
const downloadDirectory = `\${{ runner.temp }}/${previewCommentArtefactName}`;

/** The workflow's token, which the comment job passes to the download and the comment action. */
const workflowToken = `\${{ secrets.GITHUB_TOKEN }}`;

/** The user's own token, which reads and pushes the SDK repositories. The name is a stainlex choice. */
const sdkToken = `\${{ secrets.STAINLEX_SDK_TOKEN }}`;

/** The SDK repository a user names in the push workflow, and where it is checked out. */
const exampleSdk = { repository: 'your-org/your-sdk', path: 'out/typescript' };

/** What both headers say about the steps of `languageToolchainSteps`. */
const languageStepsComment =
  '# The uv, Python and Go steps serve Python and Go SDKs: delete those of a language you do not build.';

/**
 * The `preview_comment_author` entry, the one value both the comment workflow (which writes the
 * comment) and the push workflow (which trusts it) pass, so the two are always rendered together.
 * A user who passes another token as `github_token` changes it to that token's login in both.
 *
 * @type {[string, string]}
 */
const previewCommentAuthorInput = ['preview_comment_author', previewCommentAuthor];

/** The comment job's probe step, whose output gates the download and the comment. */
const probeStepId = 'probe';

/** The comment job's gate: the preview run uploaded the comment artefact. */
const uploadedCondition = `\${{ steps.${probeStepId}.outputs.uploaded == 'true' }}`;

/**
 * The probe's script: lists the completed run's artefacts by the comment artefact's name and says
 * whether there is one. It reads the run id from the event payload, not from an expression.
 */
const probeScript = [
  'const { data } = await github.rest.actions.listWorkflowRunArtifacts({',
  '  owner: context.repo.owner,',
  '  repo: context.repo.repo,',
  '  run_id: context.payload.workflow_run.id,',
  `  name: ${JSON.stringify(previewCommentArtefactName)},`,
  '});',
  "core.setOutput('uploaded', String(data.total_count > 0));",
].join('\n');

/** The base branch the push workflow runs on: `branch`'s declared default. */
const baseBranch = honouredActionInputs.find(({ name }) => name === 'branch')?.defaultValue;

/**
 * Renders one step. Every scalar is a JSON string, which is also a valid YAML scalar.
 *
 * @param {string} uses the action the step runs
 * @param {ReadonlyArray<[string, string | boolean]>} inputs the step's `with:` entries
 * @param {string | null} condition the step's `if:`, or `null`
 * @param {string | null} id the step's `id:`, or `null`
 * @returns {string[]} the step's lines, indented for a job's `steps:`
 */
function renderStep(uses, inputs, condition = null, id = null) {
  const keys = [
    ['id', id],
    ['if', condition],
    ['uses', uses],
  ].filter(([, value]) => value !== null);
  const lines = keys.map(
    ([key, value], index) => `      ${index === 0 ? '- ' : '  '}${key}: ${JSON.stringify(value)}`,
  );
  lines.push('        with:');
  for (const [name, value] of inputs) {
    lines.push(`          ${name}: ${JSON.stringify(value)}`);
  }
  return lines;
}

/**
 * Renders the unprivileged `pull_request` workflow.
 *
 * @param {string} header the generated-file line
 * @param {readonly string[]} toolchainSpecifiers the pinned check toolchain packages
 * @returns {string} the file's text, LF-terminated
 */
function renderPreviewWorkflow(header, toolchainSpecifiers) {
  const uploadCondition = `\${{ !cancelled() }}`;
  return [
    header,
    '# stainlex preview, part 1 of 2: shows what a pull request does to your SDKs. It builds them from the base and from',
    '# the pull request, compares the two and packs the new ones, so that everybody can try them.',
    '#',
    '# Copy this file and `stainlex-preview-comment.yml` to `.github/workflows/`. Nothing in them has to be changed.',
    '# This part has a read-only token and no secrets, so it is safe on pull requests from forks. Part 2 posts the result.',
    languageStepsComment,
    `name: ${JSON.stringify(previewWorkflowName)}`,
    'on:',
    '  pull_request:',
    '    types: [opened, synchronize, reopened]',
    'permissions:',
    '  contents: read',
    'jobs:',
    '  preview:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    ...renderStep('actions/checkout@v4', [
      ['fetch-depth', '0'],
      ['persist-credentials', false],
    ]),
    ...languageToolchainSteps,
    ...renderToolchainInstallStep(toolchainSpecifiers),
    ...renderStep(renderActionReference('preview'), [['output_dir', defaultPreviewDirectoryName]]),
    ...renderStep(
      'actions/upload-artifact@v4',
      [
        ['name', previewCommentArtefactName],
        ['path', `${defaultPreviewDirectoryName}/${previewCommentFileName}`],
        ['if-no-files-found', 'ignore'],
      ],
      uploadCondition,
    ),
    ...renderStep(
      'actions/upload-artifact@v4',
      [
        ['name', previewPackagesArtefactName],
        ['path', `${defaultPreviewDirectoryName}/${previewArtefactsDirectoryName}/`],
        ['if-no-files-found', 'ignore'],
      ],
      uploadCondition,
    ),
    '',
  ].join('\n');
}

/**
 * Renders the privileged `workflow_run` workflow.
 *
 * @param {string} header the generated-file line
 * @returns {string} the file's text, LF-terminated
 */
function renderCommentWorkflow(header) {
  return [
    header,
    '# stainlex preview, part 2 of 2: posts the result of part 1 as one comment on the pull request, and updates that',
    '# comment on every push. It never checks out or runs code of the pull request.',
    '#',
    '# Copy it to `.github/workflows/` on your default branch: GitHub runs this part from there.',
    '# Do you pass another token as `github_token`? Then set `preview_comment_author` to the login it writes as, here and',
    '# in `stainlex-push.yml`.',
    `name: ${JSON.stringify(previewCommentWorkflowName)}`,
    'on:',
    '  workflow_run:',
    `    workflows: [${JSON.stringify(previewWorkflowName)}]`,
    '    types: [completed]',
    'permissions:',
    '  actions: read',
    '  pull-requests: write',
    'jobs:',
    '  comment:',
    `    if: ${JSON.stringify(`\${{ github.event.workflow_run.event == 'pull_request' }}`)}`,
    '    runs-on: ubuntu-latest',
    '    steps:',
    ...renderStep('actions/github-script@v7', [['script', probeScript]], null, probeStepId),
    ...renderStep(
      'actions/download-artifact@v4',
      [
        ['name', previewCommentArtefactName],
        ['path', downloadDirectory],
        ['run-id', `\${{ github.event.workflow_run.id }}`],
        ['github-token', workflowToken],
      ],
      uploadedCondition,
    ),
    ...renderStep(
      renderActionReference('comment'),
      [
        ['output_dir', downloadDirectory],
        ['github_token', workflowToken],
        previewCommentAuthorInput,
      ],
      uploadedCondition,
    ),
    '',
  ].join('\n');
}

/**
 * Renders the `push` workflow, the one owner of a push to the base branch.
 *
 * @param {string} header the generated-file line
 * @param {readonly string[]} toolchainSpecifiers the pinned check toolchain packages
 * @returns {string} the file's text, LF-terminated
 */
function renderPushWorkflow(header, toolchainSpecifiers) {
  const group = `${sdkRepoConcurrencyGroupPrefix}/${exampleSdk.repository}/\${{ github.ref_name }}`;
  return [
    header,
    '# stainlex push: on every push to `main`, builds your SDKs and commits them to their repositories, on the branches',
    '# `generated` and `next`. After the merge of a pull request with a preview, it uses the commit messages as you edited',
    '# them in the preview comment.',
    '#',
    '# Copy this file to `.github/workflows/`. Before you use it:',
    `# 1. Put the repository of your SDK in place of \`${exampleSdk.repository}\`, in \`group\` and in the second checkout.`,
    "# 2. Set `path` of that checkout to the target's `output_path`, as seen from the root of this repository, and add it to",
    '#    `.gitignore`. Do you have several SDKs? Repeat the checkout for each.',
    '# 3. Store a token as the secret `STAINLEX_SDK_TOKEN`: a GitHub App or personal access token that may write the',
    '#    contents of the SDK repositories (`contents: write`), and nothing else.',
    '# 4. Is your base branch not `main`? Change `branches`.',
    '# Do not run the `build` action on the same push: this workflow builds already.',
    languageStepsComment,
    `name: ${JSON.stringify(pushWorkflowName)}`,
    'on:',
    '  push:',
    `    branches: [${JSON.stringify(baseBranch)}]`,
    'permissions:',
    '  contents: write',
    '  pull-requests: read',
    'concurrency:',
    `  group: ${JSON.stringify(group)}`,
    '  cancel-in-progress: false',
    '  queue: max',
    'jobs:',
    '  push:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    ...renderStep('actions/checkout@v4', [['fetch-depth', '2']]),
    ...renderStep('actions/checkout@v4', [
      ['repository', exampleSdk.repository],
      ['path', exampleSdk.path],
      ['fetch-depth', '0'],
      ['token', sdkToken],
    ]),
    ...languageToolchainSteps,
    ...renderToolchainInstallStep(toolchainSpecifiers),
    ...renderStep(renderActionReference('push'), [
      ['github_token', workflowToken],
      previewCommentAuthorInput,
    ]),
    '',
  ].join('\n');
}

/**
 * Every generated workflow, by path relative to the output directory.
 *
 * @param {string} header the generated-file line
 * @param {readonly string[]} toolchainSpecifiers the pinned check toolchain packages
 * @returns {Array<[string, string]>} the files' paths and text
 */
export function renderWorkflows(header, toolchainSpecifiers) {
  return [
    [previewWorkflowPath, renderPreviewWorkflow(header, toolchainSpecifiers)],
    [previewCommentWorkflowPath, renderCommentWorkflow(header)],
    [pushWorkflowPath, renderPushWorkflow(header, toolchainSpecifiers)],
    [syncWorkflowPath, `${header}\n${syncWorkflowTemplate}`],
  ];
}
