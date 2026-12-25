import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { EnvService } from '@stainlex/core';

import { offlineInstallEnvironment, repositoryRoot, runTool } from './e2e-support.js';
import { replaceOnce } from '../support/replace-once.mts';

/** The lockfile the MCP server's seed is installed from (M8 task 702). */
const seedLockfilePath = join(repositoryRoot, 'tools/seeds/mcp-server-pnpm-lock.yaml');

const environmentNames = Object.keys(new EnvService().resolveProcessEnvironment());

/** Whether the seeded pnpm store is named in the environment. */
const isSeedAvailable = environmentNames.some(
  // The copy of the environment is case-sensitive, and Windows reports its variable names in any case.
  (name) => name.toLowerCase() === 'pnpm_config_store_dir',
);

/**
 * Whether the suites that install a generated MCP server run. A local run without the seeded store skips them (seed it
 * with `node tools/seed-sdk-store.mjs` and set `pnpm_config_store_dir`); in CI a missing store fails them instead.
 */
export const isMcpInstallExpected = isSeedAvailable || environmentNames.includes('CI');

/**
 * Installs a generated MCP server offline from the seeded store, frozen to the seed's lockfile, and compiles it into
 * its `dist`.
 *
 * @param serverDirectory - the package, inside the repository's scratch directory, so `tsc` finds `@types/node` in
 *   a `node_modules` above it, as it does in an SDK, whose root declares it.
 * @throws Error when no store is seeded, or with the output of the step that failed.
 */
export async function installMcpServer(serverDirectory: string): Promise<void> {
  if (!isSeedAvailable) {
    throw new Error('pnpm_config_store_dir is not set: CI must restore the SDK seed (task 702).');
  }
  // The seed's lockfile pins the range's one seeded version; the package declares the range itself.
  const lockfile = replaceOnce(
    readFileSync(seedLockfilePath, 'utf8'),
    'specifier: 1.32.3',
    'specifier: ^1.32.3',
  );
  writeFileSync(join(serverDirectory, 'pnpm-lock.yaml'), lockfile);
  const isWindows = process.platform === 'win32';
  const installArgs = ['install', '--ignore-workspace', '--frozen-lockfile', '--offline'];
  const install = await runTool(
    isWindows ? 'cmd.exe' : 'pnpm',
    isWindows ? ['/d', '/s', '/c', 'pnpm', ...installArgs] : installArgs,
    serverDirectory,
    offlineInstallEnvironment,
  );
  if (install.exitCode !== 0) {
    throw new Error(`pnpm install failed: ${install.stdout}${install.stderr}`);
  }
  const compile = await runTool(
    process.execPath,
    ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.json'],
    serverDirectory,
  );
  if (compile.exitCode !== 0) {
    throw new Error(`tsc failed: ${compile.stdout}${compile.stderr}`);
  }
}
