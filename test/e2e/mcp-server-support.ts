import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { EnvService } from '@stainlex/core';
import { expect } from 'vitest';

import {
  copyFixture,
  frozenInstallEnvironment,
  repositoryRoot,
  runBin,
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

/** The Deno that `pnpm seed:deno` puts in the checkout. */
export const seededDeno = join(
  repositoryRoot,
  '.cache/deno',
  process.platform === 'win32' ? 'deno.exe' : 'deno',
);

/**
 * Whether the suites that install the server skip: a local run without the seeded store does (seed it with
 * `node tools/seed-sdk-store.mjs` and set `pnpm_config_store_dir`). In CI a missing store fails them instead.
 */
export const isMcpInstallSkipped = !isStoreSeeded && environment.CI === undefined;

/**
 * Builds the acme M0 fixture's TypeScript SDK with the built CLI, offline: the suites compile the server themselves.
 *
 * @param directory - the scratch directory the fixture is copied to.
 * @param options - text added to the config's `typescript` target, such as `, options: { mcp_server: true }`.
 * @param replacements - further changes to the copy: a file, a text that is in it once, and the text to put there.
 * @returns the codes of the Error findings. The build exits 1 when there is one, and 0 when there is none.
 */
export async function buildMcpFixtureSdk(
  directory: string,
  options: string,
  replacements: ReadonlyArray<readonly [string, string, string]> = [],
): Promise<readonly string[]> {
  copyFixture(join(repositoryRoot, 'test/fixtures/acme/m0'), directory);
  const configPath = join(directory, 'stainlex.yml');
  const target = 'typescript: { package_name: acme';
  const config = replaceOnce(readFileSync(configPath, 'utf8'), target, `${target}${options}`);
  writeFileSync(configPath, config);
  for (const [file, text, replacement] of replacements) {
    const path = join(directory, file);
    writeFileSync(path, replaceOnce(readFileSync(path, 'utf8'), text, replacement));
  }
  const { outcome, result } = await runJson(directory, ['build', '--skip-tests', '--offline']);
  expect(result.writtenTargets).toMatchObject([{ target: 'typescript' }]);
  const errorCodes = result.diagnostics
    .filter(({ severity }) => severity === DiagnosticSeverity.error)
    .map(({ code }) => code);
  expect(outcome.exitCode).toBe(errorCodes.length === 0 ? 0 : 1);
  return errorCodes;
}

/**
 * Compiles the SDK, installs its MCP server's packages offline from the seeded store, frozen to the seed's lockfile, and
 * compiles the server into its `dist`.
 *
 * @param serverDirectory - the server's package directory, in its SDK, inside the repository's scratch directory: `tsc`
 *   finds `@types/node` in a `node_modules` above it, as it does in an SDK, whose root declares it.
 * @throws Error when the store is not seeded, or with the output of the step that failed.
 */
export async function installMcpServer(serverDirectory: string): Promise<void> {
  if (!isStoreSeeded) {
    throw new Error('pnpm_config_store_dir is not set: CI must restore the SDK seed (task 702).');
  }
  const compileSdk = await runBin(
    'typescript/bin/tsc',
    ['-p', 'tsconfig.build.json'],
    join(serverDirectory, '../..'),
  );
  requireSuccess('tsc of the SDK', compileSdk);
  const manifestPath = join(serverDirectory, 'package.json');
  leaveOutDeno(manifestPath);
  writeFileSync(join(serverDirectory, 'pnpm-lock.yaml'), buildLockfile(manifestPath));
  const isWindows = process.platform === 'win32';
  const installArgs = ['install', '--ignore-workspace', '--frozen-lockfile', '--offline'];
  const install = await runTool(
    isWindows ? 'cmd.exe' : 'pnpm',
    isWindows ? ['/d', '/s', '/c', 'pnpm', ...installArgs] : installArgs,
    serverDirectory,
    frozenInstallEnvironment,
  );
  requireSuccess('pnpm install', install);
  const compile = await runTool(
    process.execPath,
    ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.json'],
    serverDirectory,
  );
  requireSuccess('tsc of the server', compile);
}

/** Takes out the optional Deno, which the seed does not hold: the suites name the seeded one in `DENO_PATH`. */
function leaveOutDeno(manifestPath: string): void {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, object>;
  delete manifest.optionalDependencies;
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
}

/**
 * The seed's lockfile, with the range the package declares and its link to the SDK it is generated with, without the
 * packages that this server does not declare.
 */
function buildLockfile(manifestPath: string): string {
  const { dependencies: declared } = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
    readonly dependencies: Readonly<Record<string, string>>;
  };
  const seed = readFileSync(join(repositoryRoot, 'tools/seeds/mcp-server-pnpm-lock.yaml'), 'utf8');
  const ranged = replaceOnce(seed, 'specifier: 1.32.3', 'specifier: ^1.32.3');
  const dependencies = '  .:\n    dependencies:\n';
  const sdkLink = '      acme:\n        specifier: link:../..\n        version: link:../..\n';
  const linked = replaceOnce(ranged, dependencies, `${dependencies}${sdkLink}`);
  const [list = ''] = /^ {4}dependencies:\n(?: {6}.*\n)+/mu.exec(linked) ?? [];
  const pruned = list.replaceAll(/^ {6}'?([^\s':]+)'?:\n(?: {8}.*\n)+/gmu, (entry, name: string) =>
    name in declared ? entry : '',
  );
  return replaceOnce(linked, list, pruned);
}

function requireSuccess(
  step: string,
  { exitCode, stdout, stderr }: Awaited<ReturnType<typeof runTool>>,
): void {
  if (exitCode !== 0) {
    throw new Error(`${step} failed: ${stdout}${stderr}`);
  }
}

/**
 * Starts the compiled server and connects to it.
 *
 * @param serverDirectory - the server's package directory.
 * @param args - Node's arguments: `dist/index.js` and the server's options.
 * @param env - the environment variables the server has besides the system's; none by default.
 * @param requestTimeoutMs - how long the connection and each request may take; a minute by default.
 * @returns the connected session.
 */
export function openMcpSession(
  serverDirectory: string,
  args: readonly string[],
  env: Readonly<Record<string, string>> = {},
  requestTimeoutMs = 60_000,
): Promise<IMcpStdioSession> {
  return createMcpStdioSession({
    command: process.execPath,
    args: [...args],
    cwd: serverDirectory,
    env,
    requestTimeoutMs,
  });
}

/**
 * Reads the command that starts the server over HTTP out of its README.
 *
 * @param serverDirectory - the server's package directory.
 * @returns the options after `--transport=http`.
 * @throws Error when the README has no such command.
 */
export function readHttpCommand(serverDirectory: string): readonly string[] {
  const readme = readFileSync(join(serverDirectory, 'README.md'), 'utf8');
  const [, options] = /^npx -y \S+ --transport=http (.*)$/mu.exec(readme) ?? [];
  if (options === undefined) {
    throw new Error('the README has no command for HTTP');
  }
  return options.split(' ');
}
