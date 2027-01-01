import {
  observedCiCheckoutActionReference,
  ryeInstallStepLines,
  ryeSyncCommand,
} from '@stainlex/writer-kit';

import type { ICiPackageManagerSteps } from '../interfaces/i-ci-package-manager-steps.js';

/**
 * The pinned checkout action every job starts with (`L .github/workflows/ci.yml:24@a345491`).
 */
const checkoutStepLines: readonly string[] = [
  `      - uses: ${observedCiCheckoutActionReference}`,
  '',
];

/**
 * The job condition that runs a job on every push, and on a pull request only when it comes from a fork,
 * so a branch pushed to the repository is not tested twice (`L .github/workflows/ci.yml:22@a345491`). The
 * observed condition also skips a commit message that belongs to the hosted generator and runs another job
 * only in the owner's repository: neither is written.
 */
const jobConditionLine = `    if: github.event_name == 'push' || github.event.pull_request.head.repo.fork`;

/** The Rye form's CI steps (`L .github/workflows/ci.yml:26-35,63@a345491`). */
const ryeSteps: ICiPackageManagerSteps = {
  installStepLines: [...ryeInstallStepLines, ''],
  syncCommand: ryeSyncCommand,
  buildCommand: 'rye build',
};

/** The uv form's CI steps: UNCONFIRMED, since no observed uv SDK's CI file is pinned here. */
const uvSteps: ICiPackageManagerSteps = {
  installStepLines: [
    '      # Not observed in a Stainless SDK: stainlex wrote this uv install step itself',
    '      - name: Install uv',
    '        run: |',
    '          curl -LsSf https://astral.sh/uv/install.sh | sh',
    '          echo "$HOME/.local/bin" >> $GITHUB_PATH',
    '',
  ],
  syncCommand: 'uv sync --all-extras',
  buildCommand: 'uv build',
};

/**
 * Renders `.github/workflows/ci.yml`: the lint, build and test jobs, each with a 10 minute timeout, on
 * `ubuntu-latest`, triggered by a push to any branch and by pull requests
 * (`A .github/workflows/ci.yml:19,39,79@40155da` for the job set and the timeouts, the file itself from
 * `L .github/workflows/ci.yml:1-104@a345491`).
 *
 * @remarks
 * No hosted step is written (P8): no `depot` runner chosen by repository owner, no OIDC token and
 * no tarball upload to the hosted registry, no codegen branch exclusions. The scripts are called directly,
 * as `L .github/workflows/ci.yml:38,101,104@a345491` does, because they are written executable. The uv form is the Rye form with uv's installer,
 * `uv sync --all-extras` and `uv build`: no observed uv SDK's CI file is pinned here, so its install step and
 * build command are UNCONFIRMED. There is no Python version matrix: version and Pydantic coverage are
 * in `scripts/test` (`A scripts/test:57-85@40155da`).
 *
 * @param isUv - whether the SDK uses uv rather than Rye.
 * @returns the lines.
 */
export const renderCiWorkflowLines = (isUv: boolean): string[] => {
  const { installStepLines, syncCommand, buildCommand } = isUv ? uvSteps : ryeSteps;
  const jobHead = (name: string): string[] => [
    `  ${name}:`,
    '    timeout-minutes: 10',
    `    name: ${name}`,
    '    runs-on: ubuntu-latest',
    jobConditionLine,
    '    steps:',
    ...checkoutStepLines,
    ...installStepLines,
  ];
  return [
    'name: CI',
    'on:',
    '  push:',
    '    branches:',
    "      - '**'",
    '  pull_request:',
    '',
    'jobs:',
    ...jobHead('lint'),
    '      - name: Install dependencies',
    `        run: ${syncCommand}`,
    '',
    '      - name: Run lints',
    '        run: ./scripts/lint',
    '',
    ...jobHead('build'),
    '      - name: Install dependencies',
    `        run: ${syncCommand}`,
    '',
    '      - name: Run build',
    `        run: ${buildCommand}`,
    '',
    ...jobHead('test'),
    '      - name: Bootstrap',
    '        run: ./scripts/bootstrap',
    '',
    '      - name: Run tests',
    '        run: ./scripts/test',
  ];
};
