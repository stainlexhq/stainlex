import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { EnvService } from '@stainlex/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { resolvePackageCaches } from '../../tools/seed-mcp-package.mjs';
import {
  copyFixture,
  type ICliRun,
  offlineInstallEnvironment,
  repositoryRoot,
  resolveSuiteScratchRoot,
  runCli,
  runJson,
  testTimeoutMs,
} from './e2e-support.js';
import { isMcpInstallSkipped } from './mcp-server-support.js';
import { mcpFixtures } from '../support/determinism-fixtures.mts';
import { replaceOnce } from '../support/replace-once.mts';

/**
 * `stainlex build` checks the generated MCP server (F31, M9 task 765): it compiles the server against the SDK and
 * starts it. Offline: npm installs the server's packages from the cache that `tools/seed-mcp-package.mjs` filled.
 */

const scratchRoot = resolveSuiteScratchRoot('mcp-build-check');
const environment = {
  ...resolvePackageCaches(new EnvService().resolveProcessEnvironment()),
  ...offlineInstallEnvironment,
  STAINLEX_CACHE_DIR: join(scratchRoot, 'cache'),
};

/** Copies the acme M0 fixture with the given TypeScript options. */
function stageFixture(name: string, options: string): string {
  const directory = join(scratchRoot, name);
  copyFixture(join(repositoryRoot, 'test/fixtures/acme/m0'), directory);
  const configPath = join(directory, 'stainlex.yml');
  const target = 'typescript: { package_name: acme';
  const config = replaceOnce(readFileSync(configPath, 'utf8'), target, `${target}${options}`);
  writeFileSync(configPath, config);
  return directory;
}

/** Runs `stainlex build` and returns how it ended. */
const build = (directory: string, ...options: readonly string[]): Promise<ICliRun> =>
  runJson(directory, ['build', ...options], testTimeoutMs, environment);

/** Lists the findings about the check, each with its message, which says why a check could not run. */
const listCheckFindings = ({ result }: ICliRun): readonly string[] =>
  result.diagnostics
    .map(({ code, message }) => `${code}: ${message}`)
    .filter((finding) => /^(?:Toolchain\/|LinterCommandError|TestCommandError)/u.test(finding));

describe.skipIf(isMcpInstallSkipped)(
  'build checks the MCP server',
  { timeout: testTimeoutMs },
  () => {
    beforeAll(() => {
      rmSync(scratchRoot, { recursive: true, force: true });
    });

    afterAll(() => {
      rmSync(scratchRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }, testTimeoutMs);

    it('writes the SDK unchecked with --offline and a cold cache, and exits 0', async () => {
      const run = await build(
        stageFixture('cold', ', options: { mcp_server: true }'),
        '--skip-tests',
        '--offline',
      );

      expect(listCheckFindings(run)).toEqual([
        expect.stringMatching(
          /^Toolchain\/EnvironmentUnavailable: The MCP server .* not checked: .*--offline/u,
        ),
      ]);
      expect(run.result.writtenTargets).toMatchObject([{ target: 'typescript' }]);
      expect(run.outcome.exitCode).toBe(0);
    });

    it('compiles the server and starts it, and leaves nothing in the SDK', async () => {
      const directory = stageFixture('checked', ', options: { mcp_server: true }');
      const run = await build(directory);

      expect(listCheckFindings(run)).toEqual([]);
      expect(run.outcome.exitCode).toBe(0);
      const serverPath = join(directory, 'out/typescript/packages/mcp-server');
      expect(readdirSync(serverPath)).not.toContain('dist');
      expect(readdirSync(serverPath)).not.toContain('node_modules');
    });

    it.each([...mcpFixtures])(
      'compiles the server of the %s fixture and starts it',
      async (name, specName) => {
        const directory = join(scratchRoot, 'mcp', name);
        copyFixture(join(repositoryRoot, 'test/fixtures/mcp', name), directory);
        const specDirectory = join('openapi', specName);
        copyFixture(
          join(repositoryRoot, 'test/fixtures', specDirectory),
          join(scratchRoot, specDirectory),
        );

        const run = await build(directory, '--target', 'typescript');

        expect(listCheckFindings(run)).toEqual([]);
        expect(run.result.writtenTargets).toMatchObject([{ target: 'typescript' }]);
        expect(run.outcome.exitCode).toBe(0);
      },
    );

    it('writes the SDK when the cache folder cannot be created, and says so in the summary (R93)', async () => {
      const directory = stageFixture('no-cache', ', options: { mcp_server: true }');
      const blocker = join(directory, 'blocker');
      writeFileSync(blocker, '');
      const cache = { ...environment, STAINLEX_CACHE_DIR: join(blocker, 'cache') };
      const run = await runCli(directory, ['build', '--skip-tests'], testTimeoutMs, cache);

      expect(run.stdout).toContain('Toolchain/EnvironmentUnavailable');
      expect(run.stdout).toMatch(/^Wrote typescript to .*and the MCP server was not checked\.$/mu);
      expect(run.exitCode).toBe(0);
    });

    it('raises MCP/NoToolsEnabled alone for a server with both tools off, and writes the SDK', async () => {
      const run = await build(
        stageFixture(
          'no-tools',
          ', options: { mcp_server: { enable_code_tool: false, enable_docs_tool: false } }',
        ),
        '--offline',
      );

      expect(listCheckFindings(run)).toEqual([]);
      expect(run.result.writtenTargets).toMatchObject([{ target: 'typescript' }]);
      expect(run.outcome.exitCode).toBe(1);
    });
  },
);
