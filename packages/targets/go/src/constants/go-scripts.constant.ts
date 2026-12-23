import {
  observedCiCheckoutActionReference,
  observedCiSetupGoActionReference,
} from '@stainlex/writer-kit';

/**
 * `scripts/bootstrap` after the Homebrew step: tidy the module, which completes the `go.sum` the writer
 * already wrote (`O scripts/bootstrap:22-24@f279718`, `A scripts/bootstrap:36-38@80df704`; M18 task 1304).
 */
export const goBootstrapLines: readonly string[] = [
  'echo "==> Installing Go dependencies…"',
  '',
  'go mod tidy -e',
];

/** `scripts/format` after the opening (`O scripts/format:7-8@f279718`, `K scripts/format:7-8@4b86a0d`). */
export const goFormatLines: readonly string[] = ['echo "==> Running gofmt -s -w"', 'gofmt -s -w .'];

/**
 * `scripts/lint` after the opening: build every package, then compile every test without running one
 * (`O scripts/lint:7-11@f279718`). K's older script stops after the build (`K scripts/lint:7-8@4b86a0d`);
 * A also builds its `examples/` module, which stainlex does not write.
 */
export const goLintLines: readonly string[] = [
  'echo "==> Running Go build"',
  'go build ./...',
  '',
  'echo "==> Checking tests compile"',
  'go test -run=^$ ./...',
];

/**
 * The test run of `scripts/test`, after the mock prelude (`O scripts/test:61-62@f279718`): every
 * package's tests, with the script's own arguments passed on.
 */
export const goTestRunLines: readonly string[] = ['echo "==> Running tests"', 'go test ./... "$@"'];

/**
 * The condition every job runs under: on a push, and on a pull request only from a fork, so a branch
 * pushed to the repository is not tested twice (`O .github/workflows/ci.yml:53,69@f279718`, the same
 * in H@8dd4897).
 */
const jobConditionLine = `    if: github.event_name == 'push' || github.event.pull_request.head.repo.fork`;

/**
 * One job's head and its first two steps: checkout, then `Setup go` on Go read from `go.mod`
 * (`O .github/workflows/ci.yml:50-61@f279718`). O leaves a blank line after the `lint` job's `if:`
 * and none after the `test` job's (`:53-55`, `:69-70`), which is kept.
 *
 * @param name - the job's name.
 * @param isSpaced - whether a blank line follows the condition.
 * @returns the lines.
 */
const renderJobHead = (name: string, isSpaced: boolean): string[] => [
  `  ${name}:`,
  '    timeout-minutes: 10',
  `    name: ${name}`,
  '    runs-on: ubuntu-latest',
  jobConditionLine,
  ...(isSpaced ? [''] : []),
  '    steps:',
  `      - uses: ${observedCiCheckoutActionReference}`,
  '',
  '      - name: Setup go',
  `        uses: ${observedCiSetupGoActionReference}`,
  '        with:',
  '          go-version-file: ./go.mod',
  '',
];

/**
 * Renders `.github/workflows/ci.yml` from the H and O file (`O .github/workflows/ci.yml:1-82@f279718`,
 * the same in H `ci.yml@8dd4897` but for the hosted repository's name; go-output-observed-v1-21): a `lint`
 * job that runs `./scripts/lint`, and a `test` job that runs `./scripts/bootstrap` then `./scripts/test`,
 * each with a 10-minute timeout and no version matrix.
 *
 * @remarks
 * - No hosted piece is written (P8): not the `build` job (`:18-48`), which uploads a tarball with an
 *   OIDC token in the hosted generator's own repository, and not the hosted runner each job picks
 *   there; `ubuntu-latest` is the runner the file picks elsewhere.
 * - UNCONFIRMED, stainlex's own: the triggers. H and O run on a push to every branch but the hosted
 *   generator's working branches, and on a pull request outside its preview branches (`:2-15`); K
 *   ignores a subset on push and has no pull-request trigger (`K ci.yml:2-9@4b86a0d`). The Go target
 *   writes a push to every branch and a bare pull request, as the Python target's `ci.yml` does.
 * - K, the older vintage, tags its actions (`@v4`, `@v5`, `K ci.yml:18,21`); H and O, the newer, pin
 *   them by commit, which is written.
 *
 * @returns the lines.
 */
export const renderGoCiWorkflowLines = (): string[] => [
  'name: CI',
  'on:',
  '  push:',
  '    branches:',
  "      - '**'",
  '  pull_request:',
  '',
  'jobs:',
  ...renderJobHead('lint', true),
  '      - name: Run lints',
  '        run: ./scripts/lint',
  ...renderJobHead('test', false),
  '      - name: Bootstrap',
  '        run: ./scripts/bootstrap',
  '',
  '      - name: Run tests',
  '        run: ./scripts/test',
];
