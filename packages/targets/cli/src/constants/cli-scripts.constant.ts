import type { ICliModuleIdentity } from '../interfaces/i-cli-module-identity.js';

/** `scripts/bootstrap` after the Homebrew step: completes `go.sum` with the Go SDK's own lines (design §4.4). */
export const cliBootstrapLines: readonly string[] = [
  'echo "==> Installing Go dependencies…"',
  '',
  'go mod tidy -e',
];

/** `scripts/format` after the opening. */
export const cliFormatLines: readonly string[] = [
  'echo "==> Running gofmt -s -w"',
  'gofmt -s -w .',
];

/** `scripts/lint` after the opening: builds every package, then compiles every test without running one. */
export const cliLintLines: readonly string[] = [
  'echo "==> Running Go build"',
  'go build ./...',
  '',
  'echo "==> Checking tests compile"',
  'go test -run=^$ ./...',
];

/**
 * The runs of `scripts/test` after the mock prelude: every test, then a compile of them for Windows, whose
 * files (`cmdutil_windows.go`) no other system builds.
 */
export const cliTestRunLines: readonly string[] = [
  'echo "==> Running tests"',
  'go test ./... "$@"',
  '',
  'echo "==> Checking tests compile on Windows"',
  'GOOS=windows GOARCH=amd64 go test -c -o /dev/null ./...',
];

/**
 * `scripts/build` after the opening.
 *
 * @param identity - the CLI's names.
 * @returns the lines, which write the program to the repository's root.
 */
export const toCliBuildLines = ({ binaryName }: ICliModuleIdentity): string[] => [
  `echo "==> Building ./${binaryName}"`,
  `go build ./cmd/${binaryName}`,
];

/**
 * `scripts/run` after the opening. Go's own output goes to standard error, so a piped result stays clean.
 *
 * @param identity - the CLI's names.
 * @returns the lines.
 */
export const toCliRunLines = ({ binaryName }: ICliModuleIdentity): string[] => [
  `go run ./cmd/${binaryName} "$@"`,
];

/**
 * `scripts/link` after the opening: builds the CLI with another Go SDK than the one `go.mod` requires.
 *
 * @param identity - the Go SDK's module path.
 * @returns the lines.
 */
export const toCliLinkLines = ({ sdkModulePath }: ICliModuleIdentity): string[] => [
  'if [ $# -eq 0 ]; then',
  '  echo "Usage: ./scripts/link <path-or-module@version>"',
  '  echo',
  '  echo "A folder, from the root of this repository: ./scripts/link ../go-sdk"',
  `  echo "A version, a branch or a commit: ./scripts/link ${sdkModulePath}@main"`,
  '  exit 1',
  'fi',
  '',
  `echo "==> Linking ${sdkModulePath} to $1"`,
  `go mod edit -replace "${sdkModulePath}=$1"`,
  'go mod tidy -e',
];

/**
 * `scripts/unlink` after the opening: undoes `scripts/link`.
 *
 * @param identity - the Go SDK's module path.
 * @returns the lines.
 */
export const toCliUnlinkLines = ({ sdkModulePath }: ICliModuleIdentity): string[] => [
  `echo "==> Unlinking ${sdkModulePath}"`,
  `go mod edit -dropreplace "${sdkModulePath}"`,
  'go mod tidy -e',
];
