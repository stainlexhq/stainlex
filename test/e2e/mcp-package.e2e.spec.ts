import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { EnvService } from '@stainlex/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildMcpSdk, mcpPackageManagers } from '../../tools/seed-mcp-package.mjs';
import type { IMcpStdioSession } from '../support/interfaces/i-mcp-stdio-session.ts';
import { repositoryRoot, testTimeoutMs } from './e2e-support.js';
import type { IBundleStart, IFakeApi, IPublishedManifest } from './interfaces/i-mcp-package.js';
import {
  callOneMethod,
  findLocalPaths,
  openInstalledServer,
  publishAndInstall,
  runSdkScript,
  startFakeApi,
  testApiKey,
  unpackBundle,
} from './mcp-package-support.js';
import { isMcpInstallSkipped } from './mcp-server-support.js';

/**
 * A user's path from the generated SDK to a running MCP server (F31, I-9), with every generated script as it is, for each
 * package manager: `scripts/bootstrap`, `scripts/build-all`, a publish and an install of the server, the bundle, and
 * `execute` from both. No step is replaced, because each one that a test once replaced was broken.
 *
 * The SDK is built outside the repository, so that nothing of stainlex's own installation can stand in for a package
 * it does not declare.
 */

// GitHub's runners have Yarn. A machine without it skips Yarn's part; in CI that fails instead.
const isYarnMissing =
  new EnvService().resolveProcessEnvironment().CI === undefined &&
  spawnSync('yarn --version', { shell: true }).status !== 0;

/** Checks that a server answers, and that code it runs calls the API with the server's credential. */
async function checkServer(session: IMcpStdioSession, api: IFakeApi): Promise<void> {
  const callCount = api.calls.length;
  try {
    expect((await session.listTools()).map(({ name }) => name)).toEqual(['execute', 'search_docs']);
    const found = await session.callTool('search_docs', {
      query: 'retrieve an account',
      language: 'typescript',
    });
    expect(JSON.stringify(found)).toContain('accounts.retrieve');

    const result = await session.callTool('execute', { code: callOneMethod });
    expect(result).toMatchObject({
      isError: false,
      content: [{ type: 'text', text: JSON.stringify({ id: 'acc_1', checked: true }, null, 2) }],
    });
    expect(api.calls.slice(callCount)).toEqual([`GET /accounts/acc_1 Bearer ${testApiKey}`]);
  } catch (error) {
    // What failed first is the reason, not how the server then ended.
    await session.close();
    throw error;
  }
  expect(await session.close()).toBe(0);
}

describe.skipIf(isMcpInstallSkipped).each(mcpPackageManagers.map((name) => [name] as const))(
  'the MCP server package of an SDK that uses %s (F31, I-9)',
  { timeout: testTimeoutMs },
  (packageManager) => {
    describe.skipIf(packageManager === 'yarn' && isYarnMissing)('built by its own scripts', () => {
      let scratch: string;
      let sdkPath: string;
      let api: IFakeApi;

      beforeAll(async () => {
        scratch = mkdtempSync(join(tmpdir(), `stainlex-mcp-${packageManager}-`));
        api = await startFakeApi();
        sdkPath = await buildMcpSdk(repositoryRoot, scratch, packageManager);
        await runSdkScript(sdkPath, 'scripts/bootstrap');
        await runSdkScript(sdkPath, 'scripts/build-all');
      }, testTimeoutMs * 2);

      afterAll(async () => {
        await api.close();
        await rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      }, testTimeoutMs);

      describe('published and installed', () => {
        let record: IPublishedManifest;
        let installedPath: string;

        beforeAll(async () => {
          ({ record, installedPath } = await publishAndInstall(sdkPath, join(scratch, 'project')));
        }, testTimeoutMs);

        it('tells the registry the version of the SDK, not a link to it', () => {
          const sdk = JSON.parse(
            readFileSync(join(sdkPath, 'package.json'), 'utf8'),
          ) as IPublishedManifest;

          expect(record.dependencies['@acme/sdk']).toBe(sdk.version);
          expect(findLocalPaths(installedPath, scratch)).toEqual([]);
          expect(existsSync(join(installedPath, 'LICENSE'))).toBe(true);
        });

        it('starts, searches the documentation and runs code that calls the API', async () => {
          const entryPoint = join(installedPath, 'dist/index.js');
          const env = { ACME_API_KEY: testApiKey, ACME_BASE_URL: api.url };

          await checkServer(
            await openInstalledServer(join(scratch, 'project'), entryPoint, env),
            api,
          );
        });
      });

      describe('packed as a bundle', () => {
        let bundlePath: string;
        let start: IBundleStart;

        beforeAll(async () => {
          bundlePath = join(scratch, 'bundle');
          start = await unpackBundle(sdkPath, bundlePath);
        }, testTimeoutMs);

        it('holds no path of this machine, and no Deno', () => {
          expect(findLocalPaths(bundlePath, scratch)).toEqual([]);
          expect(existsSync(join(bundlePath, 'node_modules/@deno'))).toBe(false);
          expect(existsSync(join(bundlePath, 'node_modules/deno'))).toBe(false);
        });

        it('starts as a host starts it, with the optional fields empty, and runs code', async () => {
          const [entryPoint = ''] = start.args;
          const env = { ...start.env, ACME_BASE_URL: api.url };

          expect(start.env).toEqual({ ACME_API_KEY: testApiKey, DENO_PATH: '' });
          await checkServer(await openInstalledServer(bundlePath, entryPoint, env), api);
        });
      });
    });
  },
);
