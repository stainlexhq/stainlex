import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IChildProcessOutcome } from '@stainlex/core';
import { GithubGitHost, GitTagService, ReviewRequestState } from '@stainlex/repo';

import { observedChangelogSections } from '../../packages/release/src/constants/changelog.constant.js';
import { defaultReleaseFileFormat } from '../../packages/release/src/constants/release-files.constant.js';
import { titleVersionPlaceholder } from '../../packages/release/src/constants/release-pull-request.constant.js';
import { VersioningStrategy } from '../../packages/release/src/enums/versioning-strategy.enum.js';
import type { IReleaseConfig } from '../../packages/release/src/interfaces/i-release-config.js';
import type { IReleasePublicationOutcome } from '../../packages/release/src/interfaces/i-release-publication-outcome.js';
import { createScratchSdk } from '../../packages/release/src/services/npm-registry-stubs.spec-support.js';
import { ReleasePublicationService } from '../../packages/release/src/services/release-publication.service.js';
import { ReleaseTitleService } from '../../packages/release/src/services/release-title.service.js';
import {
  gitExecutable,
  SpawnProcessRunner,
} from '../../packages/release/src/services/spawn-process-runner.spec-support.js';
import { VersionRulesService } from '../../packages/release/src/services/version-rules.service.js';
import type { IFakeNpmRegistry } from '../support/interfaces/i-registry-fakes.js';
import type { IScriptedGithubApi } from '../support/interfaces/i-scripted-github-api.js';
import { findNpmCli } from '../../tools/lib/npm-cli.mjs';
import { replaceOnce } from '../support/replace-once.mjs';
import { copyFixture, repositoryRoot, runJson, runTool } from './e2e-support.js';
import type { IF39ReleaseRepository } from './interfaces/i-f39-release-repository.js';
import type { IPublishScriptJob } from './interfaces/i-publish-script-job.js';

/** A path as bash reaches it: forward slashes, so a Windows path survives a shell script. */
const toPosix = (path: string): string => path.replaceAll('\\', '/');

const acmeFixtureDirectory = join(repositoryRoot, 'test/fixtures/acme/m0');
const typescriptTargetLine = 'typescript: { package_name: acme }';

/** The token the publish script is given: the fake registry does not check it, npm needs one to send. */
const fakeNpmToken = 'npm_FAKE_TOKEN_FOR_THE_LOCAL_REGISTRY';

/**
 * Builds the acme fixture with the CLI, with the given npm publishing, and returns its TypeScript output.
 *
 * @param scratchRoot - the suite's scratch directory.
 * @param name - this scenario's directory name under it.
 * @param publishSetting - the value of `targets.typescript.publish`.
 * @param codeflowSetting - the value of `codeflow`, or `null` for none.
 * @returns the directory the build wrote the TypeScript SDK to.
 * @throws Error when the build does not exit 0.
 */
export async function buildAcmeSdk(
  scratchRoot: string,
  name: string,
  publishSetting: string,
  codeflowSetting: string | null,
): Promise<string> {
  const directory = copyFixture(acmeFixtureDirectory, join(scratchRoot, name));
  const configPath = join(directory, 'stainless.yml');
  const withPublish = replaceOnce(
    readFileSync(configPath, 'utf8'),
    typescriptTargetLine,
    `typescript: { package_name: acme, publish: ${publishSetting} }`,
  );
  writeFileSync(
    configPath,
    codeflowSetting === null ? withPublish : `${withPublish}codeflow: ${codeflowSetting}\n`,
  );
  const { outcome } = await runJson(directory, ['build', '--skip-tests']);
  if (outcome.exitCode !== 0) {
    throw new Error(`build of ${name} exited ${String(outcome.exitCode)}:\n${outcome.stdout}`);
  }
  return join(directory, 'out/typescript');
}

/** The fixture's workspace file with an output path for Python beside TypeScript's. */
const workspaceWithPython =
  '{"openapi_spec":"../openapi.yml","stainless_config":"../stainless.yml","targets":{"typescript":{"output_path":"../out/typescript"},"python":{"output_path":"../out/python"}}}';

/**
 * Builds the acme fixture with the CLI as a Python SDK published to PyPI by token, and returns its
 * Python output (F39 acceptance 2 and 5 against a real Python build, task 520-P).
 *
 * @param scratchRoot - the suite's scratch directory.
 * @param name - this scenario's directory name under it.
 * @returns the directory the build wrote the Python SDK to.
 * @throws Error when the build does not exit 0.
 */
export async function buildAcmePythonSdk(scratchRoot: string, name: string): Promise<string> {
  const directory = copyFixture(acmeFixtureDirectory, join(scratchRoot, name));
  const configPath = join(directory, 'stainless.yml');
  writeFileSync(
    configPath,
    replaceOnce(
      readFileSync(configPath, 'utf8'),
      typescriptTargetLine,
      `${typescriptTargetLine}\n  python: { package_name: acme, publish: { pypi: true } }`,
    ),
  );
  writeFileSync(join(directory, '.stainless/workspace.json'), workspaceWithPython);
  const { outcome } = await runJson(directory, ['build', '--skip-tests']);
  if (outcome.exitCode !== 0) {
    throw new Error(`build of ${name} exited ${String(outcome.exitCode)}:\n${outcome.stdout}`);
  }
  return join(directory, 'out/python');
}

/**
 * Runs `bin/publish-npm` for one version against the fake npm registry, with the real npm CLI.
 *
 * @param script - the text of the generated `bin/publish-npm`.
 * @param version - the version the package declares.
 * @param registry - the started fake registry.
 * @param job - what the job releases and its variables; the scratch SDK's own files and a token unless given.
 * @returns how the script ended.
 * @remarks
 * The scratch SDK, `pnpm` and `jq` stubs are the release package's (task 579); only `npm` differs. Here it
 * is a shim that forwards to the real npm CLI with the fake as the registry, a fake token for its host and
 * a private cache, and that answers the script's `npm install --prefix <dir> npm@<version>` by copying
 * itself to `<dir>/node_modules/.bin/npm`, so nothing is fetched. The script runs asynchronously because
 * the fake is served by this process's event loop.
 */
export async function runPublishScriptAgainstFake(
  script: string,
  version: string,
  registry: IFakeNpmRegistry,
  { sdkTree, variables = { NPM_TOKEN: fakeNpmToken } }: IPublishScriptJob = {},
): Promise<IChildProcessOutcome> {
  const scratch = createScratchSdk(script, version);
  if (sdkTree !== undefined) {
    cpSync(sdkTree, join(scratch, 'sdk'), { recursive: true });
  }
  try {
    const home = join(scratch, 'home');
    const userconfig = join(home, '.npmrc');
    writeFileSync(userconfig, `//127.0.0.1:${new URL(registry.origin).port}/:_authToken=fake\n`);
    writeFileSync(
      join(scratch, 'stubs/npm'),
      [
        '#!/usr/bin/env bash',
        'if [[ "$1" == "install" ]]; then',
        '  mkdir -p "$3/node_modules/.bin"',
        '  cp "$0" "$3/node_modules/.bin/npm"',
        '  exit 0',
        'fi',
        `exec '${toPosix(process.execPath)}' '${toPosix(findNpmCli())}' --registry '${registry.origin}' --userconfig '${toPosix(userconfig)}' --cache '${toPosix(join(scratch, 'npm-cache'))}' "$@"`,
        '',
      ].join('\n'),
      { mode: 0o755 },
    );
    const launcherPath = toPosix(join(scratch, 'launch'));
    writeFileSync(
      launcherPath,
      [
        'unset NPM_TOKEN ACTIONS_ID_TOKEN_REQUEST_TOKEN GITHUB_SERVER_URL GITHUB_REPOSITORY',
        ...Object.entries(variables).map(([name, value]) => `export ${name}='${value}'`),
        `export HOME='${toPosix(home)}'`,
        `export STUB_LOG='${toPosix(join(scratch, 'calls.log'))}'`,
        `stubs='${toPosix(join(scratch, 'stubs'))}'`,
        'if command -v cygpath > /dev/null; then stubs="$(cygpath -u "$stubs")"; fi',
        'PATH="$stubs:/usr/bin:/bin" exec bash ./bin/publish-npm',
        '',
      ].join('\n'),
    );
    return await runTool('bash', [launcherPath], join(scratch, 'sdk'));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** The release configuration the publication reads: the observed release-please shape (F38). */
const releaseConfig: IReleaseConfig = {
  schema: 'https://example.invalid/schema.json',
  includeVInTag: true,
  includeComponentInTag: false,
  versioning: VersioningStrategy.prerelease,
  prerelease: true,
  bumpMinorPreMajor: true,
  bumpPatchForMinorPreMajor: false,
  pullRequestHeader: 'Automated Release PR',
  pullRequestTitlePattern: `release: ${titleVersionPlaceholder}`,
  changelogSections: observedChangelogSections,
  releaseType: 'node',
  extraFiles: [],
  format: defaultReleaseFileFormat,
};

/** Runs one git command in a scratch repository under an isolated environment; fails on a non-zero exit. */
function git(cwd: string, args: readonly string[]): string {
  const child = spawnSync(gitExecutable, args, {
    cwd,
    encoding: 'utf8',
    env: {
      GIT_AUTHOR_NAME: 'stainlex fixture',
      GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
      GIT_COMMITTER_NAME: 'stainlex fixture',
      GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
    },
  });
  if (child.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${child.stderr}`);
  }
  return child.stdout.trim();
}

/**
 * Makes a bare remote and a clone of it with a release commit pushed to `main`.
 *
 * @param root - a directory to make both in.
 * @returns the clone, the remote, the release commit and the changelog committed.
 */
export function createReleaseRepository(root: string): IF39ReleaseRepository {
  const remotePath = join(root, 'remote.git');
  const clonePath = join(root, 'clone');
  const changelog = '# Changelog\n\n## 1.0.0 (2026-11-16)\n\n### Features\n\n* the first release\n';
  mkdirSync(remotePath, { recursive: true });
  mkdirSync(clonePath, { recursive: true });
  git(remotePath, ['init', '--quiet', '--bare', '--initial-branch=main']);
  git(clonePath, ['init', '--quiet', '--initial-branch=main']);
  writeFileSync(join(clonePath, 'CHANGELOG.md'), changelog);
  git(clonePath, ['add', '--all']);
  git(clonePath, ['commit', '--quiet', '-m', 'release: 1.0.0']);
  git(clonePath, ['remote', 'add', 'origin', remotePath]);
  git(clonePath, ['push', '--quiet', 'origin', 'main']);
  return { clonePath, remotePath, commit: git(clonePath, ['rev-parse', 'HEAD']), changelog };
}

/**
 * Publishes the release of a merged release PR to the scripted GitHub API (F38, task 576).
 *
 * @param repository - the repository from {@link createReleaseRepository}.
 * @param api - the started scripted GitHub API.
 * @returns what the run wrote.
 */
export function publishRelease(
  repository: IF39ReleaseRepository,
  api: IScriptedGithubApi,
): Promise<IReleasePublicationOutcome> {
  const service = new ReleasePublicationService(
    new GithubGitHost({
      owner: 'o',
      repository: 'r',
      tokenInput: 'input-token',
      environmentToken: undefined,
      apiBaseUrl: api.origin,
      uploadBaseUrl: api.origin,
    }),
    new GitTagService(new SpawnProcessRunner(), gitExecutable),
    new ReleaseTitleService(new VersionRulesService()),
  );
  return service.publish({
    mergedRequest: {
      id: '1',
      url: null,
      head: 'release-please--branches--main--changes--next',
      base: 'main',
      title: 'release: 1.0.0',
      body: '',
      reviewers: [],
      state: ReviewRequestState.merged,
      headCommit: null,
      createdAt: null,
    },
    config: releaseConfig,
    repositoryPath: repository.clonePath,
    remote: 'origin',
    releaseCommit: repository.commit,
    changelog: repository.changelog,
    prerelease: false,
    assets: [],
  });
}
