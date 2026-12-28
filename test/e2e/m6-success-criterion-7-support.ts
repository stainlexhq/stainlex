import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { titleVersionPlaceholder } from '../../packages/release/src/constants/release-pull-request.constant.js';
import { replaceOnce } from '../support/replace-once.mjs';
import { addOptionalParameter } from '../support/spec-edits.mjs';
import { copyFixture, repositoryRoot, runJson } from './e2e-support.js';
import type { IC7Repositories } from './interfaces/i-c7-repositories.js';
import type { IC7Target } from './interfaces/i-c7-target.js';
import { git } from './m6-f38-release-support.js';

/** The API repository's name on the scripted forge, where the preview comment is posted. */
export const apiRepositoryName = 'o/r';

/** The SDK repository's name on the scripted forge: `production_repo` of the TypeScript target. */
export const sdkRepositoryName = 'acme/acme-sdk';

/** The release PR's head branch for base `main` (release workflow observed, §3). */
export const releaseHead = 'release-please--branches--main--changes--next';

/** The version the SDK is released at before the spec change. */
export const releasedVersion = '1.2.3';

/** The pull request number the spec change has on the API repository. */
export const specPullNumber = 7;

const acmeFixtureDirectory = join(repositoryRoot, 'test/fixtures/acme/m0');

/** The release-please config of the SDK: the observed fields, with the target's release type and extra files. */
function writeReleaseConfig(target: IC7Target): string {
  return `${JSON.stringify(
    {
      packages: { '.': {} },
      $schema: 'https://example.invalid/schema.json',
      'include-v-in-tag': true,
      'include-component-in-tag': false,
      versioning: 'prerelease',
      prerelease: true,
      'bump-minor-pre-major': true,
      'bump-patch-for-minor-pre-major': false,
      'pull-request-header': 'Automated Release PR',
      'pull-request-title-pattern': `release: ${titleVersionPlaceholder}`,
      'changelog-sections': [
        { type: 'feat', section: 'Features' },
        { type: 'fix', section: 'Bug Fixes' },
      ],
      'release-type': target.releaseType,
      'extra-files': target.extraFiles,
    },
    null,
    2,
  )}
`;
}

/** Makes the target the workspace's one: its `stainlex.yml` entry, and its output path in the workspace file. */
function writeTargetConfig(directory: string, target: IC7Target): void {
  const configPath = join(directory, 'stainlex.yml');
  writeFileSync(
    configPath,
    replaceOnce(
      readFileSync(configPath, 'utf8'),
      'typescript: { package_name: acme }',
      `${target.target}: ${target.targetConfig}`,
    ),
  );
  writeFileSync(
    join(directory, '.stainlex', 'workspace.json'),
    JSON.stringify({
      openapi_spec: '../openapi.yml',
      stainless_config: '../stainlex.yml',
      targets: { [target.target]: { output_path: `../out/${target.target}` } },
    }),
  );
}

/**
 * Makes the API repository: the acme fixture on `main`, its target released from the SDK repository, and a `spec-change` branch that adds an optional parameter to the spec.
 *
 * @param root - the scenario's scratch directory.
 * @param target - the target the config names.
 * @returns the repository's path.
 */
export function createApiRepository(root: string, target: IC7Target): string {
  const apiPath = join(root, 'api');
  cpSync(acmeFixtureDirectory, apiPath, { recursive: true });
  writeTargetConfig(apiPath, target);
  writeFileSync(join(apiPath, '.gitignore'), 'out/\n');
  git(apiPath, ['init', '--quiet', '--initial-branch=main']);
  git(apiPath, ['add', '--all']);
  git(apiPath, ['commit', '--quiet', '-m', 'base']);
  git(apiPath, ['checkout', '--quiet', '-b', 'spec-change']);
  const specPath = join(apiPath, 'openapi.yml');
  writeFileSync(specPath, addOptionalParameter(readFileSync(specPath, 'utf8')));
  git(apiPath, ['commit', '--quiet', '--all', '-m', 'add a note to create']);
  git(apiPath, ['checkout', '--quiet', 'main']);
  return apiPath;
}

/**
 * Makes the SDK's bare remote as a customer's repository holds it before the spec change:
 * `generated` at the first commit (the previous generation), and `main` and `next` one commit on, which adds the release files
 * and is tagged `v1.2.3`.
 *
 * @param root - the scenario's scratch directory.
 * @param baseSdkPath - the SDK as built from the API before the spec change, which the
 *   first commit holds.
 * @param target - the target, whose release type and extra files the release config names.
 * @returns the remote's path.
 */
export function createSdkRemote(root: string, baseSdkPath: string, target: IC7Target): string {
  const remotePath = join(root, 'remotes', `${sdkRepositoryName}.git`);
  const seedPath = join(root, 'sdk-seed');
  mkdirSync(remotePath, { recursive: true });
  mkdirSync(seedPath, { recursive: true });
  git(remotePath, ['init', '--quiet', '--bare', '--initial-branch=main']);
  git(seedPath, ['init', '--quiet', '--initial-branch=main']);
  cpSync(baseSdkPath, seedPath, { recursive: true });
  git(seedPath, ['add', '--all']);
  git(seedPath, ['commit', '--quiet', '-m', 'first']);
  git(seedPath, ['branch', 'generated']);
  writeFileSync(join(seedPath, 'release-please-config.json'), writeReleaseConfig(target));
  writeFileSync(
    join(seedPath, '.release-please-manifest.json'),
    `{\n  ".": "${releasedVersion}"\n}\n`,
  );
  writeFileSync(
    join(seedPath, 'CHANGELOG.md'),
    `# Changelog\n\n## ${releasedVersion} (2026-11-01)\n\n* the release before\n`,
  );
  git(seedPath, ['add', '--all']);
  git(seedPath, ['commit', '--quiet', '-m', `release: ${releasedVersion}`]);
  git(seedPath, ['tag', `v${releasedVersion}`]);
  git(seedPath, ['branch', 'next']);
  git(seedPath, ['remote', 'add', 'origin', remotePath]);
  git(seedPath, ['push', '--quiet', 'origin', 'main', 'generated', 'next', `v${releasedVersion}`]);
  return remotePath;
}

/**
 * Writes the `stainlex.yml` the release workflow's second checkout holds: the API repository's,
 * which names the SDK repository.
 *
 * @param root - the scenario's scratch directory.
 * @param apiPath - the API repository.
 * @returns the config's path.
 */
export function copyReleaseConfig(root: string, apiPath: string): string {
  const configPath = join(root, 'config', 'stainlex.yml');
  mkdirSync(join(root, 'config'), { recursive: true });
  cpSync(join(apiPath, 'stainlex.yml'), configPath);
  return configPath;
}

/**
 * Builds the API repository's `main` with the CLI, as the previous generation of the SDK.
 *
 * @param root - the scenario's scratch directory.
 * @param target - the target to build.
 * @returns the directory the build wrote the target's SDK to.
 * @throws Error when the build does not exit 0.
 */
export async function buildBaseSdk(root: string, target: IC7Target): Promise<string> {
  const directory = copyFixture(acmeFixtureDirectory, join(root, 'base-build'));
  writeTargetConfig(directory, target);
  const { outcome } = await runJson(directory, ['build', '--skip-tests']);
  if (outcome.exitCode !== 0) {
    throw new Error(`the base build exited ${String(outcome.exitCode)}:
${outcome.stdout}`);
  }
  return join(directory, 'out', target.target);
}

/**
 * Clones the SDK remote to the target's output path with its branches, as a run that diffs or
 * integrates starts from, so the preview has a baseline to diff against.
 *
 * @param repositories - the scenario's repositories.
 * @param target - the target.
 * @returns the clone's path.
 */
export function cloneSdkRemote(repositories: IC7Repositories, target: IC7Target): string {
  const { apiPath, sdkRemotePath } = repositories;
  const clonePath = join(apiPath, 'out', target.target);
  mkdirSync(join(apiPath, 'out'), { recursive: true });
  git(apiPath, ['clone', '--quiet', sdkRemotePath, clonePath]);
  for (const branch of ['generated', 'next']) {
    git(clonePath, ['branch', branch, `origin/${branch}`]);
  }
  return clonePath;
}

/**
 * Merges the spec change into `main` with a merge commit, as the forge's merge button does.
 *
 * @param apiPath - the API repository.
 * @returns the merge commit.
 */
export function mergeSpecChange(apiPath: string): string {
  const message = `Merge pull request #${String(specPullNumber)}`;
  git(apiPath, ['merge', '--quiet', '--no-ff', '-m', message, 'spec-change']);
  return git(apiPath, ['rev-parse', 'HEAD']);
}
