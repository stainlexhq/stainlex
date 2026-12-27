import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  ChildProcessService,
  childProcessKillGraceMs,
  EnvService,
  type IChildProcessOutcome,
  stainlexVersion,
} from '@stainlex/core';

import type { IToolchainPackageLock } from '../../apps/action/tools/toolchain-lockfile.mjs';
import { packCli, type IPackedCli } from '../../apps/cli/tools/pack-cli.mjs';
import { findNpmCli } from '../../tools/lib/npm-cli.mjs';
import {
  planReleaseInstallSeed,
  registryUrl,
  requireReleaseInstallSeed,
} from '../../tools/seed-release-install.mjs';
import { startFakeNpmRegistry } from '../support/fake-npm-registry.mts';
import type { IFakeNpmRegistry } from '../support/interfaces/i-registry-fakes.js';
import { repositoryRoot, resolveSuiteScratchRoot } from './e2e-support.js';
import type { IInstalledCli, INpmLsPackage } from './interfaces/i-release-tarball.js';

/**
 * What the release tarball suite (release 0.1, R3, task 1122) shares: the packed `@stainlex/cli`
 * installed the way a user installs it, and the runs of the installed CLI.
 *
 * npm honours a dependency's `npm-shrinkwrap.json` only when the registry's packument flags the version
 * `_hasShrinkwrap: true`, which registry.npmjs.org sets at publish; `npm install <tarball>` re-resolves the
 * tree. So the tarball is published to the loopback fake registry, which sets the flag and serves the
 * tarball, and installed from there by name, never by file.
 *
 * The install is `--offline`: the dependencies come from the npm cache `pnpm seed:release-install`
 * filled, copied so the seed is never written to. npm keys its cache by URL, so the install names the
 * registry the seed fetched from (never contacted, being offline) and points only the `@stainlex` scope
 * at the fake. Offline, npm cannot ask the fake either, so `npm cache add` fetches the CLI's packument
 * and tarball from the fake into the copied cache first: the one step that talks to a registry, and only
 * to loopback.
 *
 * The project, the copied cache and `STAINLEX_CACHE_DIR` live under the operating system's temp
 * directory, outside the repository with no `node_modules` above them, so nothing the CLI or the SDKs it
 * builds resolve can come from the repository's installation. Every child runs with an isolated
 * environment, so `NODE_PATH` and the `npm_config_*` variables pnpm exports never reach it.
 */

/** The packed tarball and the manifests are kept here, inside the repository: nothing resolves from them. */
export const suiteScratchRoot = resolveSuiteScratchRoot('release-tarball');

/** How long one npm, conformance or build child may run. */
const childTimeoutMs = 240_000;

/** How long one run of `hash-build-output.mjs` may run: it builds every determinism fixture. */
export const hashTimeoutMs = 1_200_000;

/** The cap on a child's kept output: `npm ls --all --json` of the whole tree fits well inside it. */
const outputLimitChars = 20_000_000;

/** The installed package's bin, below the project. */
const installedBinPath = join('node_modules', '@stainlex', 'cli', 'dist', 'stainlex.mjs');

const childProcessService = new ChildProcessService(new EnvService(), childProcessKillGraceMs * 5);

/**
 * Runs a Node script as a child with an isolated environment: only `PATH`, `SYSTEMROOT`, `TEMP`, `TMP`
 * and `environment` reach it.
 *
 * @param args - the script and its arguments, run with the Node running the suite.
 * @param cwd - where it runs.
 * @param environment - the child's own variables.
 * @param timeoutMs - how long it may run.
 * @returns how it ended and what it printed.
 */
export function runIsolatedNode(
  args: readonly string[],
  cwd: string,
  environment: Readonly<Record<string, string>>,
  timeoutMs: number = childTimeoutMs,
): Promise<IChildProcessOutcome> {
  return childProcessService.run({
    command: process.execPath,
    args,
    cwd,
    environment,
    timeoutMs,
    outputLimitChars,
    isEnvironmentIsolated: true,
  });
}

/**
 * Runs npm with the scratch user config and the given cache, and requires it to exit 0.
 *
 * @param scratchDirectory - the suite's scratch directory, holding the user config `npmrc`.
 * @param cacheDirectory - npm's cache.
 * @param cwd - where npm runs.
 * @param args - npm's arguments.
 * @returns what npm printed.
 * @throws Error naming the command and its output when npm does not exit 0.
 */
async function runNpm(
  scratchDirectory: string,
  cacheDirectory: string,
  cwd: string,
  args: readonly string[],
): Promise<string> {
  const outcome = await runIsolatedNode([findNpmCli(), ...args], cwd, {
    npm_config_userconfig: join(scratchDirectory, 'npmrc'),
    npm_config_cache: cacheDirectory,
    npm_config_audit: 'false',
    npm_config_fund: 'false',
    npm_config_update_notifier: 'false',
  });
  if (outcome.exitCode !== 0) {
    throw new Error(`npm ${args.join(' ')} exited ${String(outcome.exitCode)}:\n${outcome.output}`);
  }
  return outcome.output;
}

/**
 * Publishes the packed tarball to the fake registry, as the release workflow publishes it to npmjs.
 * The package asks for provenance, which only a CI provider can attest, so it is turned off here.
 *
 * @param scratchDirectory - the suite's scratch directory.
 * @param registry - the started fake.
 * @param packed - what `packCli` wrote.
 */
async function publishToFake(
  scratchDirectory: string,
  registry: IFakeNpmRegistry,
  packed: IPackedCli,
): Promise<void> {
  writeFileSync(
    join(scratchDirectory, 'npmrc'),
    `//${new URL(registry.origin).host}/:_authToken=release-tarball\n`,
  );
  await runNpm(scratchDirectory, join(scratchDirectory, 'publish-cache'), scratchDirectory, [
    'publish',
    packed.tarballPath,
    '--provenance=false',
    '--access',
    'public',
    '--ignore-scripts',
    '--registry',
    `${registry.origin}/`,
  ]);
}

/**
 * Installs `@stainlex/cli@<stainlexVersion>` offline into an empty project, from the copied seed and
 * the CLI fetched from the fake into it.
 *
 * @param scratchDirectory - the suite's scratch directory.
 * @param registry - the fake the CLI was published to.
 * @returns what `npm install` printed.
 */
async function installFromFake(
  scratchDirectory: string,
  registry: IFakeNpmRegistry,
): Promise<IInstalledCli['installOutput']> {
  const npmCache = join(scratchDirectory, 'npm-cache');
  cpSync(planReleaseInstallSeed(repositoryRoot).npmCacheDirectory, npmCache, { recursive: true });
  const spec = `@stainlex/cli@${stainlexVersion}`;
  const scopeRegistry = `--@stainlex:registry=${registry.origin}/`;
  await runNpm(scratchDirectory, npmCache, scratchDirectory, ['cache', 'add', spec, scopeRegistry]);
  const projectDirectory = join(scratchDirectory, 'project');
  mkdirSync(projectDirectory);
  writeFileSync(
    join(projectDirectory, 'package.json'),
    '{"name":"release-tarball-consumer","version":"1.0.0","private":true}\n',
  );
  return runNpm(scratchDirectory, npmCache, projectDirectory, [
    'install',
    '--offline',
    '--registry',
    `${registryUrl}/`,
    scopeRegistry,
    spec,
  ]);
}

/**
 * Packs the CLI once, publishes it to the fake registry and installs it offline into an empty project
 * outside the repository.
 *
 * @param scratchDirectory - an empty directory under the operating system's temp directory.
 * @returns the installed CLI.
 * @throws Error naming `pnpm seed:release-install` when the seed is missing or was seeded for another
 *   shrinkwrap, and naming the npm command when npm fails.
 */
export async function installPackedCli(scratchDirectory: string): Promise<IInstalledCli> {
  requireReleaseInstallSeed(repositoryRoot);
  const packed = await packCli(join(suiteScratchRoot, 'package'));
  const registry = await startFakeNpmRegistry();
  try {
    await publishToFake(scratchDirectory, registry, packed);
    const installOutput = await installFromFake(scratchDirectory, registry);
    const shrinkwrap = JSON.parse(
      readFileSync(join(packed.packageDirectory, 'npm-shrinkwrap.json'), 'utf8'),
    ) as IToolchainPackageLock;
    const projectDirectory = join(scratchDirectory, 'project');
    return {
      scratchDirectory,
      projectDirectory,
      binPath: join(projectDirectory, installedBinPath),
      cacheDirectory: join(scratchDirectory, 'stainlex-cache'),
      shrinkwrap,
      installOutput,
    };
  } finally {
    await registry.stop();
  }
}

/**
 * Runs the installed CLI with `node`, as its bin shim does, with `STAINLEX_CACHE_DIR` in scratch.
 *
 * @param installed - the installed CLI.
 * @param cwd - where it runs.
 * @param args - the command line after `stainlex`.
 * @param environment - the run's own variables, on top of `STAINLEX_CACHE_DIR`, which they may replace.
 * @returns how it ended and what it printed.
 */
export function runInstalledCli(
  installed: IInstalledCli,
  cwd: string,
  args: readonly string[],
  environment: Readonly<Record<string, string>> = {},
): Promise<IChildProcessOutcome> {
  return runIsolatedNode([installed.binPath, ...args], cwd, {
    STAINLEX_CACHE_DIR: installed.cacheDirectory,
    ...environment,
  });
}

/**
 * Runs `npm ls --all --json` in the project, offline.
 *
 * @param installed - the installed CLI.
 * @returns npm's JSON document; npm exited 0, so it found nothing missing, invalid or extraneous.
 */
export async function listInstalledTree(installed: IInstalledCli): Promise<INpmLsPackage> {
  const output = await runNpm(
    installed.scratchDirectory,
    join(installed.scratchDirectory, 'npm-cache'),
    installed.projectDirectory,
    ['ls', '--all', '--json', '--offline'],
  );
  return JSON.parse(output) as INpmLsPackage;
}

/**
 * Lists each installed package as `name@version`, at any depth.
 *
 * @param dependencies - one level of `npm ls --all --json`.
 * @returns the packages; an optional package npm skipped on this platform has no version and is left out.
 */
function collectInstalledPackages(
  dependencies: INpmLsPackage['dependencies'] = {},
): readonly string[] {
  return Object.entries(dependencies).flatMap(([name, entry]) => [
    ...(entry.version === undefined ? [] : [`${name}@${entry.version}`]),
    ...collectInstalledPackages(entry.dependencies),
  ]);
}

/**
 * Lists the shrinkwrap's packages as `name@version`, leaving out those whose `os` or `cpu` excludes
 * this machine: npm skips an optional package for another platform.
 *
 * @param shrinkwrap - the packed shrinkwrap.
 * @returns the packages this machine installs.
 */
function collectLockedPackages(shrinkwrap: IToolchainPackageLock): readonly string[] {
  return Object.entries(shrinkwrap.packages)
    .filter(([path]) => path !== '')
    .filter(
      ([, entry]) =>
        (entry.os?.includes(process.platform) ?? true) &&
        (entry.cpu?.includes(process.arch) ?? true),
    )
    .map(
      ([path, entry]) => `${path.slice(path.lastIndexOf('node_modules/') + 13)}@${entry.version}`,
    );
}

/**
 * Compares the installed tree below `@stainlex/cli` with the packed shrinkwrap by `name@version`, so
 * hoisting or nesting differences that npm may make do not count.
 *
 * @param tree - `npm ls --all --json` of the project.
 * @param shrinkwrap - the packed shrinkwrap.
 * @returns each differing package as `installed, not locked: <name@version>` or `locked, not
 *   installed: <name@version>`, sorted; empty when the trees are equal.
 */
export function listTreeDifferences(
  tree: INpmLsPackage,
  shrinkwrap: IToolchainPackageLock,
): readonly string[] {
  const installed = new Set(
    collectInstalledPackages(tree.dependencies?.['@stainlex/cli']?.dependencies),
  );
  const locked = new Set(collectLockedPackages(shrinkwrap));
  return [
    ...[...installed]
      .filter((key) => !locked.has(key))
      .map((key) => `installed, not locked: ${key}`),
    ...[...locked]
      .filter((key) => !installed.has(key))
      .map((key) => `locked, not installed: ${key}`),
  ].sort();
}
