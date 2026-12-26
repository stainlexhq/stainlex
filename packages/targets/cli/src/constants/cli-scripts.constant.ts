import { mockLogFileName } from '@stainlex/writer-kit';

import type { ICliModuleIdentity } from '../interfaces/i-cli-module-identity.js';
import { toShellWord } from './cli-shell-word.constant.js';

/** What a script says and does when a module cannot be loaded. */
const unchangedModuleLines: readonly string[] = [
  '  echo >&2',
  '  echo "Go could not load the modules above, so go.mod and go.sum are unchanged." >&2',
];

/** The same for the Go SDK, which cannot be loaded until it is published, with what to do. */
const toMissingSdkLines = ({ sdkModulePath }: ICliModuleIdentity): string[] => [
  ...unchangedModuleLines,
  `  echo ${toShellWord(`If the Go SDK ${sdkModulePath} is not published yet, publish it first, or use a local copy of it:`)} >&2`,
  '  echo "  ./scripts/link <path to the Go SDK>" >&2',
  '  exit 1',
];

/**
 * Edits `go.mod` and tidies it on a copy, so a module Go cannot load leaves both module files as they were.
 *
 * @param edit - the arguments of `go mod edit`.
 * @param failureLines - what to do when tidying fails.
 */
const toModuleEditLines = (edit: string, failureLines: readonly string[]): string[] => [
  'copy=$(mktemp -d)',
  `trap 'rm -rf "$copy"' EXIT`,
  'cp go.mod go.sum "$copy"',
  `go mod edit ${edit} "$copy/go.mod"`,
  'if ! go mod tidy -modfile="$copy/go.mod"; then',
  ...failureLines,
  'fi',
  'cp "$copy/go.mod" "$copy/go.sum" .',
];

/**
 * `scripts/bootstrap` after the opening: completes `go.sum` with the Go SDK's own lines (design §4.4).
 * `go mod tidy` writes nothing when it fails.
 *
 * @param identity - the Go SDK's module path.
 * @returns the lines.
 */
export const toCliBootstrapLines = (identity: ICliModuleIdentity): string[] => [
  'echo "==> Installing Go dependencies…"',
  '',
  'if ! go mod tidy; then',
  ...toMissingSdkLines(identity),
  'fi',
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
 * What the CLI's own scripts leave in its folder, which `.gitignore` names and a build goes over
 * (`ITargetWriter.listScriptOutputs`): the program of `scripts/build`, under its Windows name too, the mock
 * server's log, and the manual page that `@manpages` writes, compressed or not.
 *
 * @param identity - the CLI's names.
 * @returns the patterns, in `.gitignore`'s form.
 */
export const listCliScriptOutputs = ({ binaryName }: ICliModuleIdentity): string[] => [
  `/${binaryName}`,
  `/${binaryName}.exe`,
  `/${mockLogFileName}`,
  `/man/man1/${binaryName}.1`,
  `/man/man1/${binaryName}.1.gz`,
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
  `  echo ${toShellWord(`A version, a branch or a commit: ./scripts/link ${sdkModulePath}@main`)}`,
  '  exit 1',
  'fi',
  '',
  `echo ${toShellWord(`==> Linking ${sdkModulePath} to`)} "$1"`,
  ...toModuleEditLines(`-replace ${toShellWord(sdkModulePath)}="$1"`, [
    ...unchangedModuleLines,
    '  exit 1',
  ]),
];

/**
 * `scripts/unlink` after the opening: undoes `scripts/link`.
 *
 * @param identity - the Go SDK's module path.
 * @returns the lines.
 */
export const toCliUnlinkLines = (identity: ICliModuleIdentity): string[] => [
  `echo ${toShellWord(`==> Unlinking ${identity.sdkModulePath}`)}`,
  ...toModuleEditLines(
    `-dropreplace ${toShellWord(identity.sdkModulePath)}`,
    toMissingSdkLines(identity),
  ),
];
