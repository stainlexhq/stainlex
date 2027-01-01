import { renderCliJobSetupLines, renderGoreleaserStepLines } from '@stainlex/writer-kit';

/** Where the workflow that builds and uploads a release is written (D207). */
export const goreleaserPublishWorkflowPath = '.github/workflows/publish-release.yml';

/**
 * Writes `publish-release.yml` (F39, D207, M10 task 821): on a version tag, GoReleaser builds the CLI and uploads it to the
 * tag's GitHub release.
 *
 * @remarks
 * - stainlex pushes the tag when a release PR is merged (F38), with a token that starts other workflows. The upload needs
 *   only the workflow's own token, so `contents: write` is the one permission, on this one job (ruling R62).
 * - Nothing is taken from a cache another branch could have filled, and nothing changes the checkout before the build:
 *   GoReleaser refuses a changed one.
 * - It can be run by hand too (F39), on a tag alone: a branch has no version to release.
 * - The tag reaches GoReleaser as a variable, since a commit can carry two tags. No expression stands in a command.
 *
 * @param releaseEnvironment - the GitHub environment the job runs in, or `null`.
 * @param secretVariables - the repository's secrets the release reads besides the workflow's own token.
 * @returns the file's text.
 */
export const renderPublishReleaseWorkflow = (
  releaseEnvironment: string | null,
  secretVariables: readonly string[],
): string =>
  `${[
    '# Runs when a version tag is pushed, which merging a release pull request does.',
    '# To run it by hand after a failure, choose the tag, not a branch.',
    'name: Publish Release',
    'on:',
    '  workflow_dispatch:',
    '',
    '  push:',
    '    tags:',
    "      - 'v*'",
    '',
    'permissions: {}',
    '',
    'jobs:',
    '  publish:',
    '    name: publish',
    '    runs-on: ubuntu-latest',
    "    if: github.ref_type == 'tag'",
    ...(releaseEnvironment === null
      ? []
      : [
          "    # Its deployment rules must allow the tags 'v*': this runs on a tag, not on a branch.",
          `    environment: ${JSON.stringify(releaseEnvironment)}`,
        ]),
    '    permissions:',
    '      contents: write',
    '',
    ...renderCliJobSetupLines(['fetch-depth: 0'], ['cache: false']),
    ...renderGoreleaserStepLines('release --clean'),
    '        env:',
    `          GITHUB_TOKEN: \${{ secrets.GITHUB_TOKEN }}`,
    `          GORELEASER_CURRENT_TAG: \${{ github.ref_name }}`,
    ...secretVariables.map((name) => `          ${name}: \${{ secrets.${name} }}`),
  ].join('\n')}\n`;
