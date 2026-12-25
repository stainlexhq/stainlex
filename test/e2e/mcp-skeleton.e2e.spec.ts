import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  copyFixture,
  repositoryRoot,
  resolveSuiteScratchRoot,
  runJson,
  runTool,
  testTimeoutMs,
} from './e2e-support.js';
import { installMcpServer, isMcpInstallExpected } from './mcp-package-support.js';
import type { IMcpStdioSession } from '../support/interfaces/i-mcp-stdio-session.ts';
import { createMcpStdioSession } from '../support/mcp-stdio-session.mts';
import { replaceOnce } from '../support/replace-once.mts';
import { listFiles } from '../support/tree-manifest.mts';
import { DiagnosticSeverity } from '../../packages/diagnostics/src/index.js';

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

const fixtureDirectory = join(repositoryRoot, 'test/fixtures/acme/m0');
const scratchRoot = resolveSuiteScratchRoot('mcp-skeleton');
const outputRelativePath = 'out/typescript';
const plainSdkDirectory = join(scratchRoot, 'plain', outputRelativePath);
const mcpSdkDirectory = join(scratchRoot, 'mcp', outputRelativePath);
const serverPrefix = 'packages/mcp-server/';
const serverDirectory = join(mcpSdkDirectory, serverPrefix);

/**
 * Builds the fixture's TypeScript SDK with the built CLI.
 *
 * @param name - the scratch copy's directory name.
 * @param options - text added to the config's `typescript` target.
 * @returns the codes of the Error findings.
 */
async function buildSdk(name: string, options: string): Promise<readonly string[]> {
  const directory = copyFixture(fixtureDirectory, join(scratchRoot, name));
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
  return createMcpStdioSession({
    command: process.execPath,
    args: toServerArguments(preloadPath),
    cwd: serverDirectory,
    env: {},
    requestTimeoutMs: 60_000,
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
    plainErrors = await buildSdk('plain', '');
    mcpErrors = await buildSdk('mcp', ', options: { mcp_server: true }');
    plainFiles = readSdk(plainSdkDirectory);
    mcpFiles = readSdk(mcpSdkDirectory);
  }, testTimeoutMs);

  afterAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  // The same build with and without the option. That an SDK without it is unchanged by this feature is proved by the
  // determinism manifests (`tools/hash-build-output.mjs`), compared before and after.
  it('writes no mcp file and the same bytes without mcp_server', () => {
    const sdkFiles = new Map([...mcpFiles].filter(([path]) => !path.startsWith(serverPrefix)));

    expect([...plainFiles.keys()].filter((path) => /mcp/iu.test(path))).toEqual([]);
    expect(sdkFiles).toEqual(plainFiles);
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

  describe.skipIf(!isMcpInstallExpected)(
    'installed offline and compiled',
    { timeout: testTimeoutMs },
    () => {
      beforeAll(async () => {
        await installMcpServer(serverDirectory);
      }, testTimeoutMs);

      it('lists execute and search_docs to the shared v2 client over protocol 2025-11-25 (U-10)', async () => {
        await checkServer();
      });

      it('answers a call of each tool, and refuses an unknown one', async () => {
        const session = await openSession();
        try {
          for (const [name, input] of [
            ['execute', { code: '' }],
            ['search_docs', { query: 'accounts', language: 'http' }],
          ] as const) {
            expect(await session.callTool(name, input)).toMatchObject({
              isError: true,
              content: [
                { type: 'text', text: expect.stringMatching(/not implemented/iu) as string },
              ],
            });
          }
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
          process.stdout.write = (chunk, ...rest) => write(String(chunk).replace('search_docs', 'search_doc'), ...rest);`,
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
