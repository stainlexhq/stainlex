#!/usr/bin/env node
// Seeds what a generated SDK with an MCP server installs, for `mcp-package.e2e.spec.ts` to run its scripts offline.
//
// That suite runs the generated `scripts/bootstrap` and `scripts/build-all` as they are, with each package manager, and
// installs the published server. Each manager reads a cache of its own, and the bundle and the published server are
// installed with npm whatever the SDK uses. So this script does the same once, online: it builds the SDK for each
// manager, runs its two scripts and keeps what they fetched. The bundle holds the versions the SDK's lockfile chose, and an
// install of the published server takes the newest its ranges allow, so the server is installed once as a user does too.
//
// No version younger than the seed's cutoff is chosen (`tools/lib/seed-release-age.mjs`, R86). pnpm and npm have a setting for
// it. Yarn 1 has none, so its seed installs a committed lockfile, frozen; its offline install then has nothing else to
// choose from. No install script runs.
//
// THIS SCRIPT USES THE NETWORK. It is for CI and a developer's deliberate run, never for a test. The caches of npm and
// Yarn go beside pnpm's store (`pnpm_config_store_dir`), so CI caches one folder.
//
// The optional `deno` package is about 100 MB, and the suite runs the code tool on the Deno of `tools/seed-deno.mjs`. So
// it is left out for pnpm and npm, which pass over an optional package they cannot find offline. Yarn stops, so its cache
// has it.
//
// Usage: node tools/seed-mcp-package.mjs [manager...]     (after `pnpm build`; needs pnpm, npm and Yarn 1)

import { execFile, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { EnvService } from '@stainlex/core';

import { findNpmCli } from './lib/npm-cli.mjs';
import { openSeed } from './lib/seed-release-age.mjs';

/** The package managers a generated SDK can use (`options.package_manager`). */
export const mcpPackageManagers = ['pnpm', 'npm', 'yarn'];

/** The lockfile Yarn's seed installs from, in the repository (`tools/generate-mcp-yarn-lockfile.mjs`). */
export const mcpYarnLockfile = 'tools/seeds/mcp-server-yarn.lock';

/** The line of the acme M0 fixture's config that names the TypeScript package. */
const fixtureTargetLine = 'typescript: { package_name: acme }';

/**
 * Names the caches of npm and Yarn, beside pnpm's store.
 *
 * @param {Readonly<Record<string, string | undefined>>} environment - the process's environment.
 * @returns {Record<string, string>} the variables npm and Yarn read them from; none when pnpm's store is not named.
 */
export function resolvePackageCaches(environment) {
  // The copy of the environment is case-sensitive, and Windows reports its variable names in any case.
  const store = Object.entries(environment).find(
    ([name]) => name.toLowerCase() === 'pnpm_config_store_dir',
  )?.[1];
  return store === undefined
    ? {}
    : {
        npm_config_cache: join(dirname(store), 'npm-cache'),
        YARN_CACHE_FOLDER: join(dirname(store), 'yarn-cache'),
      };
}

/**
 * Builds the acme M0 fixture's SDK, `@acme/sdk`, with an MCP server, `@acme/sdk-mcp`.
 *
 * @param {string} repositoryRoot - the stainlex checkout, with the CLI built.
 * @param {string} directory - an existing directory outside the checkout, so that no manager finds a workspace above.
 * @param {string} packageManager - the SDK's package manager.
 * @param {NodeJS.ProcessEnv | null} onlineEnvironment - the environment of a build that may use the network, which then
 * installs with npm what `build` checks the server with; `null` for an offline build, which leaves the server unchecked.
 * @returns {Promise<string>} the SDK's directory.
 * @throws {Error} with the CLI's output when it wrote no server.
 */
export async function buildMcpSdk(
  repositoryRoot,
  directory,
  packageManager,
  onlineEnvironment = null,
) {
  const fixturePath = join(directory, 'fixture');
  cpSync(join(repositoryRoot, 'test/fixtures/acme/m0'), fixturePath, { recursive: true });
  const configPath = join(fixturePath, 'stainlex.yml');
  const target = `typescript: { package_name: '@acme/sdk', publish: { npm: true }, options: { mcp_server: true, package_manager: ${packageManager} } }`;
  writeFileSync(
    configPath,
    readFileSync(configPath, 'utf8').replace(fixtureTargetLine, () => target),
  );
  // Not `spawnSync`: the spec's worker must go on answering Vitest while the CLI runs, or the run fails.
  const cliPath = join(repositoryRoot, 'apps/cli/dist/main.js');
  const output = await new Promise((resolve) => {
    execFile(
      process.execPath,
      [cliPath, 'build', '--skip-tests', ...(onlineEnvironment === null ? ['--offline'] : [])],
      { cwd: fixturePath, ...(onlineEnvironment === null ? {} : { env: onlineEnvironment }) },
      (_error, stdout, stderr) => {
        resolve(`${stdout}${stderr}`);
      },
    );
  });
  // Not its exit status: a server is all the caller needs, and only its absence stops the seed.
  const sdkPath = join(directory, 'sdk');
  const outputPath = join(fixturePath, 'out/typescript');
  if (!existsSync(join(outputPath, 'packages/mcp-server/package.json'))) {
    throw new Error(`The build wrote no MCP server:\n${output}`);
  }
  cpSync(outputPath, sdkPath, { recursive: true });
  return sdkPath;
}

/**
 * Takes the optional Deno out of the server's manifest.
 *
 * @param {string} manifestPath - its `package.json`.
 */
function leaveOutDeno(manifestPath) {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  delete manifest.optionalDependencies;
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
}

/**
 * Installs the SDK's and the server's dependencies with Yarn from the committed lockfile, online.
 *
 * @param {string} repositoryRoot - the stainlex checkout.
 * @param {string} sdkPath - the built SDK.
 * @param {Readonly<Record<string, string | undefined>>} environment - Yarn's environment, with its cache.
 * @throws {Error} when Yarn does not exit 0, as it does while the lockfile lacks a dependency.
 */
function installFrozenWithYarn(repositoryRoot, sdkPath, environment) {
  for (const directory of [sdkPath, join(sdkPath, 'packages/mcp-server')]) {
    copyFileSync(join(repositoryRoot, mcpYarnLockfile), join(directory, 'yarn.lock'));
    const args = ['install', '--frozen-lockfile', '--ignore-scripts', '--non-interactive'];
    const run = spawnSync('yarn', args, {
      cwd: directory,
      stdio: 'inherit',
      env: environment,
      shell: process.platform === 'win32',
    });
    if (run.status !== 0) {
      throw new Error(`yarn ${args.join(' ')} in ${directory} exited ${String(run.status)}`);
    }
  }
}

/**
 * Installs the packed SDK and server with npm in an empty project, online, as a user of the published server does.
 *
 * @param {string} sdkPath - the built SDK.
 * @param {string} projectPath - the project's folder, which must not exist.
 * @param {Readonly<Record<string, string | undefined>>} environment - npm's environment, with its cache.
 * @throws {Error} when npm does not exit 0.
 */
function installAsUser(sdkPath, projectPath, environment) {
  const runNpm = (args) => {
    const run = spawnSync(process.execPath, [findNpmCli(), ...args], {
      cwd: projectPath,
      stdio: 'inherit',
      env: environment,
    });
    if (run.status !== 0) {
      throw new Error(`npm ${args.join(' ')} exited ${String(run.status)}`);
    }
  };
  mkdirSync(projectPath);
  runNpm(['pack', sdkPath, join(sdkPath, 'packages/mcp-server/publish')]);
  const tarballs = readdirSync(projectPath).map((name) => `./${name}`);
  writeFileSync(join(projectPath, 'package.json'), '{ "private": true }\n');
  runNpm(['install', ...tarballs]);
}

/**
 * Bootstraps and builds the SDK with one package manager, online; with Yarn, installs it from the lockfile and builds it.
 *
 * @param {string} repositoryRoot - the stainlex checkout.
 * @param {string} packageManager - the manager.
 * @throws {Error} when a script does not exit 0.
 */
export async function seedMcpPackage(repositoryRoot, packageManager) {
  const scratchRoot = mkdtempSync(join(tmpdir(), 'stainlex-seed-mcp-'));
  try {
    const inherited = new EnvService().resolveProcessEnvironment();
    const environment = {
      ...inherited,
      ...resolvePackageCaches(inherited),
      ...openSeed(inherited, new Date()),
    };
    const sdkPath = await buildMcpSdk(
      repositoryRoot,
      scratchRoot,
      packageManager,
      // `mcp-build-check.e2e.spec.ts` installs what this build installs, from npm's cache.
      packageManager === 'npm'
        ? { ...environment, STAINLEX_CACHE_DIR: join(scratchRoot, 'cache') }
        : null,
    );
    if (packageManager === 'yarn') {
      installFrozenWithYarn(repositoryRoot, sdkPath, environment);
    } else {
      leaveOutDeno(join(sdkPath, 'packages/mcp-server/package.json'));
    }
    const scripts = packageManager === 'yarn' ? [] : ['scripts/bootstrap'];
    for (const script of [...scripts, 'scripts/build-all']) {
      const run = spawnSync('bash', [script], {
        cwd: sdkPath,
        stdio: 'inherit',
        env: environment,
      });
      if (run.status !== 0) {
        throw new Error(`${script} with ${packageManager} exited ${String(run.status)}`);
      }
    }
    if (packageManager === 'npm') {
      installAsUser(sdkPath, join(scratchRoot, 'project'), environment);
    }
  } finally {
    rmSync(scratchRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const named = process.argv.slice(2);
  for (const packageManager of named.length === 0 ? mcpPackageManagers : named) {
    await seedMcpPackage(fileURLToPath(new URL('..', import.meta.url)), packageManager);
  }
}
