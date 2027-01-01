// Renders the GitLab CI template (F40 "GitLab"; M6b task 594) that `generate-action-metadata.mjs`
// writes to `dist/gitlab/stainlex.gitlab-ci.yml`. The upper-case variables are the action's inputs
// (`oas_path` is `STAINLEX_OAS_PATH`; the prefix is stainlex's choice, see `gitlabInputVariablePrefix`), read by the entry files under GitLab CI; each is declared empty, and an
// empty variable is an unset input, so an untouched template sets nothing.
//
// UNCONFIRMED, none of it a pinned read of GitLab's documentation (this task had no network):
// `rules` with `if:` and `$CI_PIPELINE_SOURCE == "merge_request_event"`; `image`; `script`;
// `variables` at the top level and per job, a job's overriding the top level's; `GIT_DEPTH: "0"` for
// full history; `artifacts` with `paths` and `when: always`; the predefined variables named in
// `apps/action/src/constants/gitlab-ci.constant.ts`; a merge request pipeline checking out a
// detached commit, so that fetching the target branch into a local branch is allowed.
//
// The jobs run the bundled action's entry file by path, because the entry file's directory names the
// mode (`ActionInputService.resolveMode`). Only the modes that have a runner get a job: `sync` has
// no GitLab path yet (its forge client is GitHub's). Each job first installs the check toolchain
// (`check-toolchain.mjs`, M6 task 596), because both modes run the TypeScript lint step and `build`
// its tests too, and the runner has no `node_modules` beside the action.

import { gitlabTemplateOmittedInputs } from '../src/constants/gitlab-ci.constant.ts';
import { renderGitlabToolchainScript } from './check-toolchain.mjs';
import { actionTag, publishedRepositoryUrl, shippedFileHeader } from './published-action.mjs';

/** Where each job clones the published action to. */
const actionDirectory = '${TMPDIR:-/tmp}/stainlex-action';

/** The script line that clones the published action at the tag of its release. */
const cloneActionLine = `git -c advice.detachedHead=false clone --quiet --depth 1 --branch ${actionTag} ${publishedRepositoryUrl} "${actionDirectory}"`;

const header = [
  shippedFileHeader,
  '#',
  '# stainlex on GitLab CI: include this file from the `.gitlab-ci.yml` of the repository that holds your config.',
  '# - `stainlex-preview` runs on a merge request and posts one note that says what it does to your SDKs.',
  '# - `stainlex-build` runs on the default branch, builds your SDKs and commits them to their repositories.',
  '#',
  '# Before you use it:',
  '# 1. Add the CI/CD variable GITLAB_TOKEN, a token with the `api` scope, for the note. A CI job token does not work.',
  '# 2. Add the CI/CD variable STAINLEX_SDK_TOKEN, a token that may write to the repository of your SDK.',
  "# 3. In `stainlex-build`, set STAINLEX_SDK_URL to that repository, and STAINLEX_SDK_PATH to the target's `output_path`,",
  '#    as seen from the root of this repository. Do you have several SDKs? Repeat the line that clones it for each.',
  '# 4. A Python SDK needs uv in the image, and a Go SDK needs Go. `node:24` has neither: name an image that has them.',
  '#',
  '# An input of the action is the variable STAINLEX_<NAME>, such as STAINLEX_OAS_PATH for `oas_path`. An empty one is not',
  '# set. Releases and the spec sync run on GitHub only.',
  '',
];

/** Renders one job: its image, rules, variables, script and, when set, its artefacts. */
function renderJob(name, job) {
  const lines = [`${name}:`, '  image: node:24', '  rules:'];
  lines.push(...job.rules.map((rule) => `    - if: '${rule}'`));
  if (job.variables.length > 0) {
    lines.push('  variables:', ...job.variables.map(([key, value]) => `    ${key}: "${value}"`));
  }
  lines.push('  script:', ...job.script.map((line) => `    - ${line}`));
  if (job.artifactPath !== null) {
    lines.push('  artifacts:', '    when: always', '    paths:', `      - ${job.artifactPath}`);
  }
  return lines;
}

/**
 * Renders the template.
 *
 * @param {ReadonlyArray<{ name: string }>} honouredInputs the action's honoured inputs
 * @param {readonly string[]} toolchainSpecifiers the pinned check toolchain packages
 * @returns {string} the file's text, LF-terminated
 */
export function renderGitlabTemplate(honouredInputs, toolchainSpecifiers) {
  const toolchainScript = renderGitlabToolchainScript(toolchainSpecifiers);
  const inputVariables = honouredInputs
    .map(({ name }) => name)
    .filter((name) => !gitlabTemplateOmittedInputs.includes(name))
    .map((name) => `  STAINLEX_${name.toUpperCase()}: ""`);
  const previewDirectory = 'stainlex-preview';
  const target = '$CI_MERGE_REQUEST_TARGET_BRANCH_NAME';
  const jobs = [
    [
      'stainlex-preview',
      {
        rules: ['$CI_PIPELINE_SOURCE == "merge_request_event"'],
        variables: [
          ['GIT_DEPTH', '0'],
          ['STAINLEX_OUTPUT_DIR', previewDirectory],
        ],
        script: [
          ...toolchainScript,
          cloneActionLine,
          `git fetch origin "+refs/heads/${target}:refs/heads/${target}"`,
          `node "${actionDirectory}/preview/index.mjs"`,
        ],
        artifactPath: `${previewDirectory}/`,
      },
    ],
    [
      'stainlex-build',
      {
        rules: ['$CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH'],
        variables: [
          ['GIT_DEPTH', '0'],
          [
            'STAINLEX_SDK_URL',
            'https://oauth2:${STAINLEX_SDK_TOKEN}@gitlab.com/your-group/your-sdk.git',
          ],
          ['STAINLEX_SDK_PATH', 'out/typescript'],
        ],
        script: [
          ...toolchainScript,
          cloneActionLine,
          'git clone --quiet "$STAINLEX_SDK_URL" "$STAINLEX_SDK_PATH"',
          `node "${actionDirectory}/build/index.mjs"`,
        ],
        artifactPath: null,
      },
    ],
  ];
  const lines = [
    ...header,
    'variables:',
    ...inputVariables,
    '',
    ...jobs.flatMap(([name, job]) => [...renderJob(name, job), '']),
  ];
  return `${lines.join('\n').trimEnd()}\n`;
}
