import { renderCliJobSetupLines, renderGoreleaserStepLines } from '@stainlex/writer-kit';

/** The step that adds the Go SDK's hashes to `go.sum` before the SDK is released. */
const bootstrapLines: readonly string[] = [
  '      - name: Bootstrap',
  '        run: ./scripts/bootstrap',
  '',
];

/** One job: on a push, or a pull request from a fork, so no branch is checked twice. */
const renderJobLines = (name: string, minutes: number, steps: readonly string[]): string[] => [
  `  ${name}:`,
  `    timeout-minutes: ${String(minutes)}`,
  `    name: ${name}`,
  '    runs-on: ubuntu-latest',
  "    if: github.event_name == 'push' || github.event.pull_request.head.repo.fork",
  ...renderCliJobSetupLines(),
  ...steps,
];

/**
 * Writes a CLI repository's `.github/workflows/ci.yml` (F30, F39, D207; M10 task 821): its lints, its release built without
 * publishing it, and its tests, on every push and on a pull request from a fork, as the Go SDK's.
 *
 * @remarks
 * - The `build` job runs no `scripts/bootstrap`, which may change `go.mod` and `go.sum`: it builds what a release builds, so
 *   a commit whose release would fail fails here (M10 release review I1).
 * - It has 30 minutes, since it builds nine programs from an empty cache.
 * - No job reads a secret, and none can write to the repository. A push of a tag runs the release instead.
 *
 * @param isPublished - whether the repository has a `.goreleaser.yml`; without one (`codeflow.publish_packages: false`) the
 *   job builds the program alone.
 * @returns the file's text.
 */
export const renderCliCiWorkflow = (isPublished: boolean): string =>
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
    ...renderJobLines('lint', 10, [
      ...bootstrapLines,
      '      - name: Run lints',
      '        run: ./scripts/lint',
      '',
    ]),
    ...renderJobLines('build', 30, [
      ...(isPublished
        ? renderGoreleaserStepLines('release --snapshot --clean')
        : ['      - name: Build the program', '        run: ./scripts/build']),
      '',
    ]),
    ...renderJobLines('test', 10, [
      ...bootstrapLines,
      '      - name: Run tests',
      '        run: ./scripts/test',
    ]),
  ].join('\n')}\n`;
