import { PackageManager } from '@stainlex/sdk-model';
import { npmWorkflowNodeVersion, packageManagerCommands } from '@stainlex/writer-kit';

import type { ICiJobStep } from '../interfaces/i-ci-job-step.js';

/** The text every repository script starts with: bash, strict, in the SDK's root. */
const scriptPreamble = `#!/usr/bin/env bash

set -euo pipefail

cd "$(dirname "$0")/.."
`;

/**
 * The text of a generated SDK's `scripts/bootstrap`: installs the SDK's dependencies with its
 * package manager (F34).
 *
 * @param packageManager - the package manager, from `options.package_manager`.
 * @param hasPackages - whether the SDK has packages beside it (`mcp_server`).
 * @remarks UNCONFIRMED: AN's `scripts/bootstrap` is observed only by name (AN-M2c 5); its steps
 *   here are stainlex's own. pnpm's one install covers `packages/*` (`pnpm-workspace.yaml`). npm and Yarn
 *   install each in its own directory: Yarn 1 allows workspaces only in a private package, and the SDK is not one.
 */
export function buildBootstrapScript(packageManager: PackageManager, hasPackages: boolean): string {
  const { install } = packageManagerCommands[packageManager];
  const script = `${scriptPreamble}
echo "==> Installing dependencies"
${install}
`;
  return !hasPackages || packageManager === PackageManager.pnpm
    ? script
    : `${script}
for package in packages/*/; do
  echo "==> Installing dependencies of $package"
  (cd "$package" && ${install})
done
`;
}

/**
 * The bash expansion of every existing directory, written into `scripts/format`. It is joined from two parts because
 * written whole it reads as a JavaScript template placeholder: escaped inside a template literal, CodeQL takes the
 * escape for a regular-expression escape (`js/useless-regexp-character-escape`); in a plain string, ESLint flags it
 * (`no-template-curly-in-string`).
 */
const directoriesExpansion = ['$', '{directories[@]}'].join('');

/**
 * The text of a generated SDK's `scripts/format`: formats the SDK's source directories with
 * Prettier, the devDependency every SDK declares (F34).
 *
 * @param packageManager - the package manager, which runs the local Prettier.
 * @remarks
 * Only the directories that exist are named, because Prettier exits non-zero for a path that
 * matches no file. UNCONFIRMED: AN's `scripts/format` is observed only by name (AN-M2c 5).
 */
export function buildFormatScript(packageManager: PackageManager): string {
  return `${scriptPreamble}
directories=()
for directory in src tests examples; do
  if [ -d "$directory" ]; then
    directories+=("$directory")
  fi
done

echo "==> Running prettier"
${packageManagerCommands[packageManager].execute} prettier --write --ignore-unknown "${directoriesExpansion}"
`;
}

/**
 * The text of a generated SDK's `scripts/lint`: type-checks the SDK, which `package.json`'s `lint`
 * script runs (F34).
 *
 * @param packageManager - the package manager, which runs the local `tsc`.
 * @remarks
 * UNCONFIRMED: AN's `scripts/lint` runs eslint, builds, runs `tsc`, attw and publint (AN-M2c 5).
 * A generated SDK declares none of eslint, attw or publint, so this one runs the `tsc` step alone.
 */
export function buildLintScript(packageManager: PackageManager): string {
  return `${scriptPreamble}
echo "==> Running tsc"
${packageManagerCommands[packageManager].execute} tsc --noEmit -p tsconfig.json
`;
}

/**
 * Writes one job of the CI workflow: a fresh runner, Node, the package manager, a bootstrap and a
 * build, then the job's own step.
 *
 * @param jobName - the job's key and name: `lint`, `build` or `test`.
 * @param packageManager - the package manager the runner may need installed.
 * @param finalStep - the job's own step, as `name` and the bash script it runs; `null` for a job
 *   that is only the build.
 */
function buildJob(
  jobName: string,
  packageManager: PackageManager,
  finalStep: ICiJobStep | null,
): string {
  const finalLines =
    finalStep === null
      ? ''
      : `      - name: ${finalStep.name}\n        run: bash ./scripts/${finalStep.script}\n`;
  return `  ${jobName}:
    name: ${jobName}
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '${npmWorkflowNodeVersion}'
${packageManagerCommands[packageManager].setupSteps}      - name: Bootstrap
        run: bash ./scripts/bootstrap
      - name: Build
        run: bash ./scripts/build-all
${finalLines}`;
}

/**
 * The text of a generated SDK's `.github/workflows/ci.yml`: a `lint`, a `build` and a `test` job on
 * `ubuntu-latest` (F34).
 *
 * @param packageManager - the package manager the jobs bootstrap with.
 * @remarks
 * Observed in AN at `sdk-v0.85.0` (AN-M2c 5): three jobs named `lint`, `build` and `test`, on Node
 * 20 (`npmWorkflowNodeVersion` here), each bootstrapping and running `build-all`. UNCONFIRMED: the triggers, the `actions/checkout`
 * and `actions/setup-node` versions, `ubuntu-latest`, and the final step of each job (`lint` and
 * `test` run the SDK's own scripts, as AN's `lint` and `test` scripts exist) are stainlex's own, as
 * the observation did not record them. The publish, release-doctor and breaking-change workflows
 * are F39's and F41's, so none is written here.
 */
export function buildCiWorkflow(packageManager: PackageManager): string {
  return `name: CI
on:
  push:
  pull_request:

jobs:
${[
  buildJob('lint', packageManager, { name: 'Lint', script: 'lint' }),
  buildJob('build', packageManager, null),
  buildJob('test', packageManager, { name: 'Test', script: 'test' }),
].join('\n')}`;
}
