#!/usr/bin/env node
// Seeds the pnpm store and metadata cache that `f34-acceptance-5` installs from, offline.
//
// That test clones a generated SDK (which has no lockfile) and runs its `scripts/bootstrap` with pnpm
// offline. An offline resolve reads pnpm's registry metadata cache as well as the content store, and a
// lockfile-only install fills the store but probably not the metadata (UNVERIFIED until the first CI
// run). So this script does what the clone does, once, online: it builds the `readme` fixture, copies
// the output out of the repository, and runs the SDK's own bootstrap there. pnpm then holds what the
// offline install will ask for.
//
// THIS SCRIPT USES THE NETWORK. It is for CI (and a developer's deliberate, online run), never for a
// test. It uses pnpm's store and cache locations from the environment as pnpm does, so CI points both
// at one directory it caches (`pnpm_config_store_dir`, `pnpm_config_cache_dir`) and the test run reads
// the same two variables.
//
// The bootstrap resolves versions under the release-age rule, and the offline installs repeat it with the same cutoff
// (`tools/lib/seed-release-age.mjs`, R86).
//
// It then installs the generated MCP server's dependencies (`mcpServerDependencies`, M8 task 702) the same
// way, from a `package.json` rendered from that constant with every range made exact (a generated server
// declares `^1.32.3`; the seed holds 1.32.3) and installed `--frozen-lockfile` against the committed
// `tools/seeds/mcp-server-pnpm-lock.yaml`, so the store never holds whatever is newest on the seeding day.
// Regenerate that lockfile when the constant changes: `pnpm install --lockfile-only --ignore-workspace`
// in a scratch directory holding the rendered manifest (the frozen install fails until it matches). The readme fixture is not built with
// `mcp_server: true` yet: until M9 honours the key (M8 task 727 writes the module), a build with it fails
// with `Config/NotYetHonoured`. M9 task 753 reads the same constant, so the two stay one list.
//
// The packages of the server's Cloudflare Worker (M9 task 759) are seeded the same way, from
// `tools/seeds/mcp-worker-pnpm-lock.yaml`. They include the Workers runtime, which the e2e suite runs the Worker in.
// Their install scripts only check or speed up a program that is there already, so none is run.
//
// Usage: node tools/seed-sdk-store.mjs      (after `pnpm build`)

import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { EnvService } from '@stainlex/core';
import { mcpServerDependencies } from '@stainlex/target-typescript';

import {
  installScriptsOff,
  openSeed,
  resolveFrozenCacheEnvironment,
} from './lib/seed-release-age.mjs';
import { docsSiteSeedCacheKeyInputs } from './seed-docs-site-cache.mjs';

/**
 * The files whose content decides what the seed holds: the lockfile (stainlex's own toolchain
 * versions) and the SDK's pinned devDependencies. CI hashes exactly these for its cache key, and the
 * spec asserts the workflow still does.
 */
export const seedCacheKeyInputs = [
  'pnpm-lock.yaml',
  'packages/targets/typescript/src/constants/sdk-dev-dependencies.constant.ts',
  'packages/targets/typescript/src/constants/mcp-server-dependencies.constant.ts',
  'tools/seeds/mcp-server-pnpm-lock.yaml',
  'tools/seeds/mcp-worker-pnpm-lock.yaml',
  // The seeds themselves: a cache that an older one filled is not used again (R86).
  'tools/seed-sdk-store.mjs',
  'tools/seed-docs-site-cache.mjs',
  'tools/lib/seed-release-age.mjs',
  // It fills the caches of npm and Yarn beside the store, in the same cache entry.
  'tools/seed-mcp-package.mjs',
  'tools/seeds/mcp-server-yarn.lock',
  // The docs site seed (M20 task 1541) fills the same store, so its inputs decide the same cache entry.
  ...docsSiteSeedCacheKeyInputs,
];

const environment = new EnvService().resolveProcessEnvironment();

/**
 * Makes every caret range of a dependency list exact.
 *
 * @param {Readonly<Record<string, string>>} dependencies - the list, name to range.
 * @returns {Record<string, string>} the list, name to version.
 */
function pinRanges(dependencies) {
  return Object.fromEntries(
    Object.entries(dependencies).map(([name, range]) => [name, range.replace(/^\^/u, '')]),
  );
}

/**
 * Plans the seed without running it: where each step runs and what it runs.
 *
 * @param {string} repositoryRoot - the stainlex checkout, with the CLI built.
 * @param {string} scratchRoot - a directory outside the checkout, so pnpm does not find stainlex's own
 *   workspace above the SDK.
 * @returns {{
 *   fixtureDirectory: string,
 *   generatedOutputPath: string,
 *   sdkPath: string,
 *   buildCommand: { command: string, args: string[], cwd: string },
 *   installCommand: { command: string, args: string[], cwd: string },
 *   mcpServerPath: string,
 *   mcpServerPackageJson: string,
 *   mcpServerLockfile: string,
 *   mcpServerInstallCommand: { command: string, args: string[], cwd: string },
 *   mcpWorkerPath: string,
 *   mcpWorkerPackageJson: string,
 *   mcpWorkerLockfile: string,
 *   mcpWorkerInstallCommand: { command: string, args: string[], cwd: string },
 * }} the plan: the fixture to copy, the output it builds, the SDK copy to install in, the two commands,
 *   and, for the MCP server and for its Worker, the directory, the exact-version `package.json`, the committed
 *   lockfile and the install command.
 */
export function planSeed(repositoryRoot, scratchRoot) {
  const fixtureCopyPath = join(scratchRoot, 'fixture');
  const sdkPath = join(scratchRoot, 'acme-typescript');
  const mcpServerPath = join(scratchRoot, 'acme-mcp-server');
  const mcpWorkerPath = join(scratchRoot, 'acme-mcp-worker');
  return {
    fixtureDirectory: join(repositoryRoot, 'test/fixtures/readme'),
    generatedOutputPath: join(fixtureCopyPath, 'out/typescript'),
    sdkPath,
    buildCommand: {
      command: process.execPath,
      args: [join(repositoryRoot, 'apps/cli/dist/main.js'), 'build', '--skip-tests'],
      cwd: fixtureCopyPath,
    },
    installCommand: { command: 'bash', args: ['scripts/bootstrap'], cwd: sdkPath },
    mcpServerPath,
    mcpServerPackageJson: `${JSON.stringify(
      {
        name: 'acme-mcp-server',
        version: '0.0.0',
        private: true,
        dependencies: pinRanges(mcpServerDependencies.server),
        devDependencies: pinRanges(mcpServerDependencies.serverDevelopment),
      },
      null,
      2,
    )}\n`,
    mcpServerLockfile: join(repositoryRoot, 'tools/seeds/mcp-server-pnpm-lock.yaml'),
    mcpServerInstallCommand: {
      command: 'pnpm',
      args: ['install', '--ignore-workspace', '--frozen-lockfile'],
      cwd: mcpServerPath,
    },
    mcpWorkerPath,
    mcpWorkerPackageJson: `${JSON.stringify(
      {
        name: 'acme-mcp-worker',
        version: '0.0.0',
        private: true,
        dependencies: mcpServerDependencies.worker,
        devDependencies: mcpServerDependencies.workerDevelopment,
      },
      null,
      2,
    )}
`,
    mcpWorkerLockfile: join(repositoryRoot, 'tools/seeds/mcp-worker-pnpm-lock.yaml'),
    mcpWorkerInstallCommand: {
      command: 'pnpm',
      args: ['install', '--ignore-workspace', '--frozen-lockfile', '--ignore-scripts'],
      cwd: mcpWorkerPath,
    },
  };
}

/**
 * Runs one planned command, inheriting this process's output and environment.
 *
 * @param {{ command: string, args: string[], cwd: string }} step - the command.
 * @param {Readonly<Record<string, string>>} [variables] - what to set on top of the environment.
 * @throws {Error} when it does not exit 0.
 */
function runStep({ command, args, cwd }, variables = {}) {
  // `shell` on Windows only: there pnpm is `pnpm.cmd`, which spawn cannot start without one.
  const outcome = spawnSync(command, args, {
    cwd,
    stdio: 'inherit',
    env: { ...environment, ...variables },
    shell: process.platform === 'win32',
  });
  if (outcome.status !== 0) {
    throw new Error(`seed step failed (${String(outcome.status)}): ${command} ${args.join(' ')}`);
  }
}

/**
 * Builds the readme fixture and installs its SDK, then the MCP server's dependencies, online into pnpm's
 * store and metadata cache.
 *
 * @param {string} repositoryRoot - the stainlex checkout.
 */
export function seedSdkStore(repositoryRoot) {
  const scratchRoot = mkdtempSync(join(tmpdir(), 'stainlex-seed-'));
  try {
    const plan = planSeed(repositoryRoot, scratchRoot);
    cpSync(plan.fixtureDirectory, join(scratchRoot, 'fixture'), { recursive: true });
    runStep(plan.buildCommand);
    cpSync(plan.generatedOutputPath, plan.sdkPath, { recursive: true });
    runStep(plan.installCommand, openSeed(environment, new Date()));
    mkdirSync(plan.mcpServerPath, { recursive: true });
    writeFileSync(join(plan.mcpServerPath, 'package.json'), plan.mcpServerPackageJson);
    copyFileSync(plan.mcpServerLockfile, join(plan.mcpServerPath, 'pnpm-lock.yaml'));
    const frozenEnvironment = {
      ...resolveFrozenCacheEnvironment(environment),
      ...installScriptsOff,
    };
    runStep(plan.mcpServerInstallCommand, frozenEnvironment);
    mkdirSync(plan.mcpWorkerPath, { recursive: true });
    writeFileSync(join(plan.mcpWorkerPath, 'package.json'), plan.mcpWorkerPackageJson);
    copyFileSync(plan.mcpWorkerLockfile, join(plan.mcpWorkerPath, 'pnpm-lock.yaml'));
    runStep(plan.mcpWorkerInstallCommand, frozenEnvironment);
  } finally {
    rmSync(scratchRoot, { recursive: true, force: true });
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  seedSdkStore(fileURLToPath(new URL('..', import.meta.url)));
}
