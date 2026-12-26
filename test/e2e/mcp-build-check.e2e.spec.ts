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
  runJson,
  testTimeoutMs,
} from './e2e-support.js';
import { isMcpInstallSkipped } from './mcp-server-support.js';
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

    it('reports a server that offers no tool as failing, and still writes the SDK (R92)', async () => {
      const run = await build(
        stageFixture(
          'no-tools',
          ', options: { mcp_server: { enable_code_tool: false, enable_docs_tool: false } }',
        ),
        '--offline',
      );

      expect(listCheckFindings(run)).toEqual([
        expect.stringMatching(/^TestCommandError: The typescript MCP server test step failed/u),
      ]);
      expect(run.result.writtenTargets).toMatchObject([{ target: 'typescript' }]);
      expect(run.outcome.exitCode).toBe(1);
    });
  },
);
