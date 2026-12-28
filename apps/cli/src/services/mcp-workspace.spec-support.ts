import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { env } from 'node:process';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach } from 'vitest';

import type { IEmptyCache } from '../interfaces/i-empty-cache.js';
import type { IMcpWorkspace } from '../interfaces/i-mcp-workspace.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);

/** The variable `EnvService.resolveCacheDirectory` reads first. */
const cacheDirectoryVariable = 'STAINLEX_CACHE_DIR';

/** The version the workspace's manifest records and its first commit is tagged with. */
export const mcpWorkspaceReleaseVersion = '0.1.0-alpha.1';

/**
 * A `release-please-config.json` in the observed Stainless shape (the pinned hypeman-go one): `prerelease`
 * versioning, `v` tags, the observed changelog sections. Shared by the release status spec and the MCP workspace.
 */
export const releaseConfig = JSON.stringify(
  {
    packages: { '.': {} },
    $schema:
      'https://raw.githubusercontent.com/stainless-api/release-please/main/schemas/config.json',
    'include-v-in-tag': true,
    'include-component-in-tag': false,
    versioning: 'prerelease',
    prerelease: true,
    'bump-minor-pre-major': true,
    'bump-patch-for-minor-pre-major': false,
    'pull-request-header': 'Automated Release PR',
    'pull-request-title-pattern': `release: ${'$'}{version}`,
    'changelog-sections': [
      { type: 'feat', section: 'Features' },
      { type: 'fix', section: 'Bug Fixes' },
      { type: 'chore', section: 'Chores' },
      { type: 'test', section: 'Tests', hidden: true },
    ],
    'release-type': 'go',
    'extra-files': ['internal/version.go', 'README.md'],
  },
  null,
  2,
);

/**
 * Runs git in a directory, without the environment a git hook exports, as a fixed author and with no line-ending
 * conversion.
 *
 * @param directory - where it runs.
 * @param args - the arguments.
 * @throws Error when git exits non-zero, with its stderr.
 */
export function runGit(directory: string, args: readonly string[]): void {
  const environment = Object.fromEntries(
    Object.entries(env).filter(([name]) => !name.startsWith('GIT_')),
  );
  const result = spawnSync(
    'git',
    ['-c', 'user.email=a@b.c', '-c', 'user.name=n', '-c', 'core.autocrlf=false', ...args],
    { cwd: directory, env: environment, encoding: 'utf8' },
  );
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  }
}

/**
 * Stages every change in a repository and commits it.
 *
 * @param directory - the repository.
 * @param message - the commit message.
 */
function commitAll(directory: string, message: string): void {
  runGit(directory, ['add', '-A']);
  runGit(directory, ['commit', '-m', message]);
}

/**
 * Commits the release config and manifest and tags that commit with the manifest's version.
 *
 * @param directory - the repository.
 */
function commitRelease(directory: string): void {
  writeFileSync(join(directory, 'release-please-config.json'), releaseConfig);
  writeFileSync(
    join(directory, '.release-please-manifest.json'),
    JSON.stringify({ '.': mcpWorkspaceReleaseVersion }, null, 2),
  );
  commitAll(directory, `chore: release ${mcpWorkspaceReleaseVersion}`);
  runGit(directory, ['tag', `v${mcpWorkspaceReleaseVersion}`]);
}

/**
 * Creates a bare repository, names it `origin` and pushes `main` and the tags to it.
 *
 * @param directory - the repository.
 * @param bareRemote - where the bare repository is created.
 */
function addBareOrigin(directory: string, bareRemote: string): void {
  mkdirSync(bareRemote);
  runGit(bareRemote, ['init', '--bare', '-b', 'main']);
  runGit(directory, ['remote', 'add', 'origin', bareRemote]);
  runGit(directory, ['push', 'origin', 'main', '--tags']);
}

/**
 * Prepares the workspace the `stainlex mcp` specs serve (M11 task 852) under `root`: the acme fixture committed on
 * `main`, the release config and manifest committed and tagged `v0.1.0-alpha.1`, one later `feat:` commit, and
 * `origin` set to a local bare repository holding `main` and the tag.
 *
 * @param root - an empty scratch directory; the workspace and the bare remote are made inside it.
 * @returns the workspace and its bare remote.
 * @remarks
 * `lint`, `diff` and `release status` each succeed in it, offline: the remote is a path, never a URL.
 */
export function prepareMcpWorkspace(root: string): IMcpWorkspace {
  const directory = join(root, 'workspace');
  const bareRemote = join(root, 'origin.git');
  cpSync(fixtureDirectory, directory, { recursive: true });
  runGit(directory, ['init', '-b', 'main']);
  commitAll(directory, 'chore: base');
  commitRelease(directory);
  writeFileSync(join(directory, 'later.txt'), 'later\n');
  commitAll(directory, 'feat(accounts): add open');
  addBareOrigin(directory, bareRemote);
  return { directory, bareRemote };
}

/**
 * Points `STAINLEX_CACHE_DIR` at a fresh empty directory for each spec of the enclosing `describe` (M11 task 852),
 * and puts the variable back as it was, and deletes the directory, after each.
 *
 * @returns the current spec's cache directory.
 * @remarks
 * Only this one variable is set and restored, so a spec's own `vi.stubEnv` calls are left alone.
 */
export function withEmptyCache(): IEmptyCache {
  let directory = '';
  let previousValue: string | undefined;
  beforeEach(() => {
    previousValue = env[cacheDirectoryVariable];
    directory = mkdtempSync(join(tmpdir(), 'stainlex-empty-cache-'));
    env[cacheDirectoryVariable] = directory;
  });
  afterEach(() => {
    if (previousValue === undefined) {
      Reflect.deleteProperty(env, cacheDirectoryVariable);
    } else {
      env[cacheDirectoryVariable] = previousValue;
    }
    rmSync(directory, { recursive: true, force: true });
  });
  return {
    get directory(): string {
      return directory;
    },
  };
}
