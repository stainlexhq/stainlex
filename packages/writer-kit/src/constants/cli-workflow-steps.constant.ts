import {
  observedCiCheckoutActionReference,
  observedCiSetupGoActionReference,
  pinnedGoreleaserActionReference,
} from './github-action-references.constant.js';

/**
 * The GoReleaser version a generated CLI's workflows run, an exact one: a release tool that holds the signing certificate
 * must not change by itself. Stainlex's own choice, as the npm and uv versions of the other publishers.
 */
const goreleaserVersion = 'v2.18.2';

/**
 * Writes the start of a job's steps in a generated CLI's workflow: the checkout and Go, as the Go SDK's own `ci.yml` has
 * them. Its CI and its release share them, so CI builds with what a release builds with.
 *
 * @param checkoutInputs - the inputs of the checkout.
 * @param goInputs - the inputs of `actions/setup-go` besides the version, which `go.mod` gives.
 * @returns the lines, the job's `steps:` key first.
 */
export const renderCliJobSetupLines = (
  checkoutInputs: readonly string[] = [],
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

/**
 * Writes the step that runs GoReleaser.
 *
 * @param goreleaserArguments - its command line.
 * @returns the lines.
 */
export const renderGoreleaserStepLines = (goreleaserArguments: string): string[] => [
  '      - name: Run GoReleaser',
  `        uses: ${pinnedGoreleaserActionReference}`,
  '        with:',
  '          distribution: goreleaser',
  `          version: ${goreleaserVersion}`,
  `          args: ${goreleaserArguments}`,
];
