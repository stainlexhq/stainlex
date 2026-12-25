import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { resolveSuiteScratchRoot, runTool, testTimeoutMs } from './e2e-support.js';
import {
  buildMcpFixtureSdk,
  installMcpServer,
  isMcpInstallSkipped,
  mcpSdkOutputPath,
  mcpServerPath,
  openMcpSession,
  seededDeno,
} from './mcp-server-support.js';
import type { IMcpStdioSession } from '../support/interfaces/i-mcp-stdio-session.ts';
import { listFiles } from '../support/tree-manifest.mts';

/**
 * The generated MCP server's walking skeleton (F31, M8 task 727): the acme M0 fixture with `mcp_server: true`
 * gains `packages/mcp-server`, and nothing else; the package compiles offline from the seeded store; and the
 * shared MCP client lists its two tools over stdio.
 *
 * Until M9 task 740 honours `mcp_server`, the build that sets it writes the SDK and still fails, on
 * `Config/NotYetHonoured` alone, which the suite asserts, so 740 changes that one expectation.
 *
 * The package is installed inside the repository's scratch directory, so `tsc` finds `@types/node` in a
 * `node_modules` above it, as it does in an SDK, whose root declares it.
 */

const scratchRoot = resolveSuiteScratchRoot('mcp-skeleton');
const plainSdkDirectory = join(scratchRoot, 'plain', mcpSdkOutputPath);
const mcpSdkDirectory = join(scratchRoot, 'mcp', mcpSdkOutputPath);
const serverPrefix = `${mcpServerPath}/`;
const serverDirectory = join(mcpSdkDirectory, serverPrefix);

/**
 * Reads every file of an SDK, keyed by its POSIX path, without the config's own hash in `.stats.yml`: the two
 * configs differ by the `mcp_server` option itself.
 */
function readSdk(directory: string): ReadonlyMap<string, string> {
  return new Map(
    listFiles(directory).map((path) => {
      const content = readFileSync(join(directory, path), 'utf8');
      return [path, path === '.stats.yml' ? content.replace(/^config_hash: .*$/mu, '') : content];
    }),
  );
}

/**
 * Writes a script Node runs before the server (`--require`), so a fault is caused from outside and no test depends on
 * how the server is written.
 */
function writePreload(name: string, script: string): string {
  const path = join(serverDirectory, `${name}.cjs`);
  writeFileSync(path, script);
  return path;
}

/** The arguments that start the compiled server, after a preload script when one is given. */
const toServerArguments = (preloadPath: string | null): string[] => [
  ...(preloadPath === null ? [] : ['--require', preloadPath]),
  'dist/index.js',
];

/** Starts the compiled server and connects to it. */
function openSession(preloadPath: string | null = null): Promise<IMcpStdioSession> {
  return openMcpSession(serverDirectory, toServerArguments(preloadPath), {
    ACME_API_KEY: 'test-key',
    DENO_PATH: seededDeno,
  });
}

/**
 * Checks what every client relies on: the two tools, the protocol version (U-10), nothing but JSON-RPC on stdout,
 * and exit 0 when the client leaves. A server that breaks any of them fails here, which the suite proves by
 * breaking each on purpose.
 */
async function checkServer(preloadPath: string | null = null): Promise<void> {
  const session = await openSession(preloadPath);
  try {
    expect((await session.listTools()).map(({ name }) => name)).toEqual(['execute', 'search_docs']);
    expect(session.protocolVersion).toBe('2025-11-25');
    const versions = session
      .stdoutLines()
      .map((line) => (JSON.parse(line) as { jsonrpc: string }).jsonrpc);
    expect(versions.length).toBeGreaterThan(0);
    expect(new Set(versions)).toEqual(new Set(['2.0']));
  } finally {
    expect(await session.close()).toBe(0);
  }
}

describe('the generated MCP server skeleton (F31, M8 task 727)', () => {
  let plainErrors: readonly string[] = [];
  let mcpErrors: readonly string[] = [];
  let plainFiles: ReadonlyMap<string, string> = new Map();
  let mcpFiles: ReadonlyMap<string, string> = new Map();

  beforeAll(async () => {
    rmSync(scratchRoot, { recursive: true, force: true });
    plainErrors = await buildMcpFixtureSdk(join(scratchRoot, 'plain'), '');
    mcpErrors = await buildMcpFixtureSdk(
      join(scratchRoot, 'mcp'),
      ', options: { mcp_server: true }',
    );
    plainFiles = readSdk(plainSdkDirectory);
    mcpFiles = readSdk(mcpSdkDirectory);
  }, testTimeoutMs);

  afterAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }, testTimeoutMs);

  // The same build with and without the option. That an SDK without it is unchanged by this feature is proved by the
  // determinism manifests (`tools/hash-build-output.mjs`), compared before and after.
  it('writes no mcp file without mcp_server, and changes only what names the server', () => {
    const sdkFiles = new Map([...mcpFiles].filter(([path]) => !path.startsWith(serverPrefix)));

    expect([...plainFiles.keys()].filter((path) => /mcp/iu.test(path))).toEqual([]);
    expect([...sdkFiles.keys()]).toEqual([...plainFiles.keys()]);
    // The README says how to install the server, the scripts install its packages and build it, and Jest
    // stays out of it.
    expect(
      [...sdkFiles].filter(([path, text]) => plainFiles.get(path) !== text).map(([path]) => path),
    ).toEqual(['README.md', 'jest.config.ts', 'scripts/bootstrap', 'scripts/build-all']);
    expect(mcpFiles.size).toBeGreaterThan(plainFiles.size);
  });

  it('reports mcp_server as not yet honoured, and nothing else as an error', () => {
    expect(plainErrors).toEqual([]);
    expect(mcpErrors).toEqual(['Config/NotYetHonoured']);
  });

  it('writes the docs index from SDKJSON, one record per method', () => {
    const entries: unknown = JSON.parse(mcpFiles.get(`${serverPrefix}src/docs-index.json`) ?? '');

    expect(entries).toMatchObject([
      {
        qualified: 'client.accounts.retrieve',
        httpMethod: 'get',
        endpoint: '/accounts/{account_id}',
      },
      { qualified: 'client.accounts.create', httpMethod: 'post', endpoint: '/accounts' },
    ]);
  });

  // A local run without the seeded store skips (seed it with `node tools/seed-sdk-store.mjs` and set
  // `pnpm_config_store_dir`). In CI a missing store fails the test instead.
  describe.skipIf(isMcpInstallSkipped)(
    'installed offline and compiled',
    { timeout: testTimeoutMs },
    () => {
      beforeAll(async () => {
        await installMcpServer(serverDirectory);
      }, testTimeoutMs);

      it('lists execute and search_docs to the shared v2 client over protocol 2025-11-25 (U-10)', async () => {
        await checkServer();
      });

      it('answers a call of execute, and refuses an unknown tool', async () => {
        const session = await openSession();
        try {
          expect(await session.callTool('execute', { code: '' })).toMatchObject({
            isError: true,
            content: [
              { type: 'text', text: expect.stringMatching(/no function named run/iu) as string },
            ],
          });
          // Invalid params, as the MCP specification has it for an unknown tool.
          await expect(session.callTool('missing', {})).rejects.toMatchObject({ code: -32602 });
        } finally {
          await session.close();
        }
      });

      it('exits 1 with the error on stderr when start-up fails', async () => {
        const preload = writePreload(
          'transport-fails',
          `const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
         StdioServerTransport.prototype.start = () => Promise.reject(new Error('no transport'));`,
        );
        const run = await runTool(process.execPath, toServerArguments(preload), serverDirectory);

        expect(run.exitCode).toBe(1);
        expect(run.stderr).toContain('no transport');
        expect(run.stdout).toBe('');
      });

      it.each([
        {
          fault: 'lists a wrong tool',
          name: 'wrong-tool',
          script: `const write = process.stdout.write.bind(process.stdout);
          process.stdout.write = (chunk, ...rest) => write(String(chunk).replace('"name":"search_docs"', '"name":"search_doc"'), ...rest);`,
          reason: 'search_doc',
        },
        {
          fault: 'writes to stdout',
          name: 'stdout-noise',
          script: `process.stdout.write('noise' + require('node:os').EOL);`,
          reason: 'noise',
        },
        {
          fault: 'exits 1 when the client leaves',
          name: 'exit-code',
          script: `process.on('exit', () => { process.exitCode = 1; });`,
          reason: 'expected 1 to be +0',
        },
        {
          fault: 'crashes at start',
          name: 'crash',
          script: `throw new Error('broken on purpose');`,
          reason: 'broken on purpose',
        },
      ])('fails the check on a server that $fault', async ({ name, script, reason }) => {
        await expect(checkServer(writePreload(name, script))).rejects.toThrow(reason);
      });
    },
  );
});
