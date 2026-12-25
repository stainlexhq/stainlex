import {
  observedCiCheckoutActionReference,
  observedCiSetupGoActionReference,
  pinnedGoreleaserActionReference,
} from '@stainlex/writer-kit';

/** Where the workflow that builds and uploads a release is written (D207). */
export const goreleaserPublishWorkflowPath = '.github/workflows/publish-release.yml';

/** Where a generated CLI's own checks are written. */
export const cliCiWorkflowPath = '.github/workflows/ci.yml';

/**
 * The GoReleaser version the workflows run, an exact one: a release tool that holds the signing certificate must not
 * change by itself. Stainlex's own choice, as the npm and uv versions of the other publishers.
 */
const goreleaserVersion = 'v2.18.2';

/**
 * One job's checkout and Go, as the Go SDK's own `ci.yml` writes them (`go-scripts.constant.ts`).
 *
 * @param checkoutInputs - the inputs of the checkout.
 * @param goInputs - the inputs of `actions/setup-go` besides the version, which `go.mod` gives.
 */
const renderSetupLines = (
  checkoutInputs: readonly string[],
  goInputs: readonly string[] = [],
): string[] => [
  '    steps:',
  `      - uses: ${observedCiCheckoutActionReference}`,
  '        with:',
  '          persist-credentials: false',
  ...checkoutInputs.map((input) => `          ${input}`),
  '',
  '      - name: Setup go',
  `        uses: ${observedCiSetupGoActionReference}`,
  '        with:',
  '          go-version-file: ./go.mod',
  ...goInputs.map((input) => `          ${input}`),
  '',
];

/** The step that runs GoReleaser with some arguments. */
const renderGoreleaserLines = (goreleaserArguments: string): string[] => [
  '      - name: Run GoReleaser',
  `        uses: ${pinnedGoreleaserActionReference}`,
  '        with:',
  '          distribution: goreleaser',
  `          version: ${goreleaserVersion}`,
  `          args: ${goreleaserArguments}`,
];

/** One job of `ci.yml`: a push, or a pull request from a fork, so no branch is checked twice. */
const renderCiJobLines = (name: string, steps: readonly string[]): string[] => [
  `  ${name}:`,
  '    timeout-minutes: 10',
  `    name: ${name}`,
  '    runs-on: ubuntu-latest',
  "    if: github.event_name == 'push' || github.event.pull_request.head.repo.fork",
  ...renderSetupLines([]),
  '      - name: Bootstrap',
  '        run: ./scripts/bootstrap',
  '',
  ...steps,
  '',
];

/**
 * Writes a generated CLI's `ci.yml` (F39, D207, M10 task 821): its lints, its release built without publishing it, and
 * its tests, on every push and on a pull request from a fork, as the Go SDK's.
 *
 * @remarks
 * No job reads a secret, and none can write to the repository. A push of a tag runs the release instead.
 *
 * @returns the file's text.
 */
export const renderCliCiWorkflow = (): string =>
  `${[
    'name: CI',
    'on:',
    '  push:',
    '    branches:',
    "      - '**'",
    '  pull_request:',
    '',
    'permissions:',
    '  contents: read',
    '',
    'jobs:',
    ...renderCiJobLines('lint', ['      - name: Run lints', '        run: ./scripts/lint']),
    ...renderCiJobLines('build', renderGoreleaserLines('release --snapshot --clean')),
    ...renderCiJobLines('test', ['      - name: Run tests', '        run: ./scripts/test']),
  ]
    .join('\n')
    .trimEnd()}\n`;

/**
 * Writes `publish-release.yml` (F39, D207, M10 task 821): on a version tag, GoReleaser builds the CLI and uploads it to the
 * tag's GitHub release.
 *
 * @remarks
 * - stainlex pushes the tag when a release PR is merged (F38), with a token that starts other workflows. The upload needs
 *   only the workflow's own token, so `contents: write` is the one permission, on this one job (ruling R62).
 * - Nothing is taken from a cache another branch could have filled, and nothing changes the checkout before the build:
 *   GoReleaser refuses a changed one.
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
    'name: Publish Release',
    'on:',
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
    ...(releaseEnvironment === null
      ? []
      : [`    environment: ${JSON.stringify(releaseEnvironment)}`]),
    '    permissions:',
    '      contents: write',
    '',
    ...renderSetupLines(['fetch-depth: 0'], ['cache: false']),
    ...renderGoreleaserLines('release --clean'),
    '        env:',
    `          GITHUB_TOKEN: \${{ secrets.GITHUB_TOKEN }}`,
    `          GORELEASER_CURRENT_TAG: \${{ github.ref_name }}`,
    ...secretVariables.map((name) => `          ${name}: \${{ secrets.${name} }}`),
  ].join('\n')}\n`;
