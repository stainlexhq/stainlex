import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { EnvService } from '@stainlex/core';
import { expect } from 'vitest';

import {
  copyFixture,
  offlineInstallEnvironment,
  repositoryRoot,
  runJson,
  runTool,
} from './e2e-support.js';
import { DiagnosticSeverity } from '../../packages/diagnostics/src/index.js';
import type { IMcpStdioSession } from '../support/interfaces/i-mcp-stdio-session.ts';
import { createMcpStdioSession } from '../support/mcp-stdio-session.mts';
import { replaceOnce } from '../support/replace-once.mts';

/** Where a build of the fixture writes the TypeScript SDK, inside the fixture's copy. */
export const mcpSdkOutputPath = 'out/typescript';

/** Where the SDK holds its MCP server. */
export const mcpServerPath = 'packages/mcp-server';

const environment = new EnvService().resolveProcessEnvironment();
// The copy of the environment is case-sensitive, and Windows reports its variable names in any case.
const isStoreSeeded = Object.keys(environment).some(
  (name) => name.toLowerCase() === 'pnpm_config_store_dir',
);

/**
 * Whether the suites that install the server skip: a local run without the seeded store does (seed it with
 * `node tools/seed-sdk-store.mjs` and set `pnpm_config_store_dir`). In CI a missing store fails them instead.
 */
export const isMcpInstallSkipped = !isStoreSeeded && environment.CI === undefined;

/**
 * Builds the acme M0 fixture's TypeScript SDK with the built CLI.
 *
 * @param directory - the scratch directory the fixture is copied to.
 * @param options - text added to the config's `typescript` target, such as `, options: { mcp_server: true }`.
 * @returns the codes of the Error findings.
 */
export async function buildMcpFixtureSdk(
  directory: string,
  options: string,
): Promise<readonly string[]> {
  copyFixture(join(repositoryRoot, 'test/fixtures/acme/m0'), directory);
  const configPath = join(directory, 'stainless.yml');
  const target = 'typescript: { package_name: acme';
  const config = replaceOnce(readFileSync(configPath, 'utf8'), target, `${target}${options}`);
  writeFileSync(configPath, config);
  const { result } = await runJson(directory, ['build', '--skip-tests']);
  expect(result.writtenTargets).toMatchObject([{ target: 'typescript' }]);
  return result.diagnostics
    .filter(({ severity }) => severity === DiagnosticSeverity.error)
    .map(({ code }) => code);
}

/**
 * Installs the generated server's packages offline from the seeded store, and compiles it.
 *
 * @param serverDirectory - the server's package directory.
 * @throws Error when the store is not seeded.
 */
export async function installMcpServer(serverDirectory: string): Promise<void> {
  if (!isStoreSeeded) {
    throw new Error('pnpm_config_store_dir is not set: CI must restore the SDK seed (task 702).');
  }
  // The seed's lockfile pins the range's one seeded version; the package declares the range itself.
  const lockfile = replaceOnce(
    readFileSync(join(repositoryRoot, 'tools/seeds/mcp-server-pnpm-lock.yaml'), 'utf8'),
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
  expect(`${install.stdout}${install.stderr}`, 'pnpm install').toContain('Done');
  expect(install.exitCode).toBe(0);
  const compile = await runTool(
    process.execPath,
    ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.json'],
    serverDirectory,
  );
  expect(`${compile.stdout}${compile.stderr}`, 'tsc').toBe('');
  expect(compile.exitCode).toBe(0);
}

/**
 * Starts the compiled server and connects to it.
 *
 * @param serverDirectory - the server's package directory.
 * @param args - Node's arguments: `dist/index.js` and the server's options.
 * @returns the connected session.
 */
export function openMcpSession(
  serverDirectory: string,
  args: readonly string[],
): Promise<IMcpStdioSession> {
  return createMcpStdioSession({
    command: process.execPath,
    args: [...args],
    cwd: serverDirectory,
    env: {},
    requestTimeoutMs: 60_000,
  });
}
