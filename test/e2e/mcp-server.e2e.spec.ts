import { rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { resolveSuiteScratchRoot, runTool, testTimeoutMs } from './e2e-support.js';
import type { IMcpApiClientModule, IMcpLoggerModule } from './interfaces/i-mcp-server-modules.js';
import {
  buildMcpFixtureSdk,
  installMcpServer,
  isMcpInstallSkipped,
  mcpSdkOutputPath,
  mcpServerPath,
  openMcpSession,
  seededDeno,
} from './mcp-server-support.js';

/**
 * The generated MCP server's entry (F31, M9 task 745): which tools it offers, how it refuses a call, the API client it
 * creates for the first call that needs one, and how it ends. One SDK has both tools and a permission in its config,
 * the other has the docs tool alone.
 */

const scratchRoot = resolveSuiteScratchRoot('mcp-server');
const serverDirectory = join(scratchRoot, 'both', mcpSdkOutputPath, mcpServerPath);
const docsServerDirectory = join(scratchRoot, 'docs-only', mcpSdkOutputPath, mcpServerPath);

const secret = 'sk-secret-value';
const credentials = { ACME_API_KEY: secret, DENO_PATH: seededDeno };

/** Starts the server with the text it is given as its whole input, and prints the server's log. */
const runWithInput = `const run = require('node:child_process').spawnSync(process.execPath, ['dist/index.js'], {
  input: process.argv[1], encoding: 'utf8' });
process.stdout.write(run.stderr);`;

/** Calls `execute` on a server started for this one call, and gives the text of its result and its log. */
async function execute(
  options: readonly string[],
  env: Readonly<Record<string, string>>,
): Promise<{ text: string; isError: boolean; log: string }> {
  const session = await openMcpSession(serverDirectory, ['dist/index.js', ...options], env);
  try {
    const { content, isError } = await session.callTool('execute', { code: '' });
    const text = content.map((block) => (block.type === 'text' ? block.text : '')).join('');
    return { text, isError: isError === true, log: session.stderrText() };
  } finally {
    expect(await session.close()).toBe(0);
  }
}

describe.skipIf(isMcpInstallSkipped)(
  'the generated MCP server entry (F31, M9 task 745)',
  { timeout: testTimeoutMs },
  () => {
    beforeAll(async () => {
      rmSync(scratchRoot, { recursive: true, force: true });
      await buildMcpFixtureSdk(
        join(scratchRoot, 'both'),
        ', options: { mcp_server: { code_exec_permissions: { blocked_methods: [create] }, instructions: Amounts are in pence. } }',
      );
      await buildMcpFixtureSdk(
        join(scratchRoot, 'docs-only'),
        ', options: { mcp_server: { enable_code_tool: false } }',
      );
      await installMcpServer(serverDirectory);
      await installMcpServer(docsServerDirectory);
    }, testTimeoutMs);

    afterAll(() => {
      rmSync(scratchRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }, testTimeoutMs);

    it('lists its tools with no credential set, and creates no client until a call', async () => {
      const session = await openMcpSession(serverDirectory, ['dist/index.js']);
      try {
        expect((await session.listTools()).map(({ name }) => name)).toEqual([
          'execute',
          'search_docs',
        ]);
        expect(session.stderrText()).toBe('');
      } finally {
        expect(await session.close()).toBe(0);
      }
    });

    it('gives the model its instructions, the custom ones when a file has them', async () => {
      const readInstructions = async (
        directory: string,
        options: readonly string[],
      ): Promise<string | undefined> => {
        const session = await openMcpSession(directory, ['dist/index.js', ...options]);
        expect(await session.close()).toBe(0);
        return session.instructions;
      };
      const path = join(serverDirectory, 'custom.md');
      writeFileSync(path, 'Only this.');

      const text = await readInstructions(serverDirectory, []);
      expect(text).toMatch(
        /Acme API[^]*search_docs[^]*execute[^]* 30 seconds[^]* 5 minutes[^]*Amounts are in pence\.$/u,
      );
      expect(await readInstructions(serverDirectory, ['--tools=code'])).not.toContain(
        'search_docs',
      );
      expect(await readInstructions(docsServerDirectory, [])).not.toContain('execute');
      expect(await readInstructions(serverDirectory, [`--custom-instructions-path=${path}`])).toBe(
        'Only this.',
      );
    });

    it('returns an error result when the client cannot be built', async () => {
      const { text, isError } = await execute([], { ACME_API_KEY: ' ' });

      expect(isError).toBe(true);
      expect(text).toContain('ACME_API_KEY');
      expect(text).toMatch(/restart/iu);
    });

    it('never prints a credential, in a result or in the log', async () => {
      const { text, log } = await execute(['--debug'], credentials);

      expect(text).toMatch(/no function named run/iu);
      expect(`${text}${log}`).not.toContain(secret);
    });

    it('offers only the tools its flags leave, and refuses the others as unknown', async () => {
      const session = await openMcpSession(serverDirectory, ['dist/index.js', '--tools=docs']);
      try {
        expect((await session.listTools()).map(({ name }) => name)).toEqual(['search_docs']);
        await expect(session.callTool('execute', { code: '' })).rejects.toMatchObject({
          code: -32602,
        });
      } finally {
        expect(await session.close()).toBe(0);
      }
    });

    it('omits the code tool when enable_code_tool is false', async () => {
      const session = await openMcpSession(docsServerDirectory, ['dist/index.js']);
      try {
        expect((await session.listTools()).map(({ name }) => name)).toEqual(['search_docs']);
        await expect(session.callTool('execute', { code: '' })).rejects.toMatchObject({
          code: -32602,
        });
      } finally {
        expect(await session.close()).toBe(0);
      }
    });

    it.each([
      ['no tool is left', ['--tools=code'], /no tool.*--tools/iu],
      ['HTTP is asked for', ['--transport=http'], /--transport=stdio/u],
      [
        'its instructions cannot be read',
        ['--custom-instructions-path=gone.md'],
        /--custom-instructions-path: cannot read "gone\.md"/u,
      ],
      ['its folder of pages is missing', ['--docs-dir=gone'], /--docs-dir: cannot read "gone"/u],
      ['a flag has a wrong value', ['--transport=smoke'], /--transport: .*stdio or http/u],
    ])('does not start when %s, and says what to do', async (_, options, message) => {
      const run = await runTool(
        process.execPath,
        ['dist/index.js', ...options],
        docsServerDirectory,
      );

      expect(run.exitCode).toBe(1);
      expect(run.stderr).toMatch(message);
      // One line, without the stack.
      expect(run.stderr.trimEnd().split('\n')).toHaveLength(1);
      expect(run.stdout).toBe('');
    });

    // The config blocks `create`, so a flag that allows nothing else leaves nothing to call.
    it('refuses code when no method may be called, and no flag undoes the config', async () => {
      const refusal = /no method.*--code-allowed-methods/isu;

      expect((await execute(['--code-allowed-methods=create'], credentials)).text).toMatch(refusal);
      expect((await execute(['--code-blocked-methods=retrieve'], credentials)).text).toMatch(
        refusal,
      );
      expect((await execute(['--code-allow-http-gets=true'], credentials)).text).not.toMatch(
        refusal,
      );
    });

    it('notes a permission pattern that matches no method', async () => {
      const { log } = await execute(['--code-blocked-methods=acounts'], credentials);

      expect(log).toContain('acounts');
      expect(log).toContain('matches no SDK method');
    });

    it('says in one line which method the block of another stops', async () => {
      const preload = join(serverDirectory, 'aliased-method.cjs');
      writeFileSync(
        preload,
        `const { mcpMethods } = require('./dist/methods.js');
        mcpMethods.push({ ...mcpMethods.find(({ name }) => name.endsWith('create')), name: 'accounts.open' });`,
      );
      const session = await openMcpSession(serverDirectory, [
        '--require',
        preload,
        'dist/index.js',
      ]);
      expect(await session.close()).toBe(0);

      expect(session.stderrText()).toMatch(/accounts\.open \(as accounts\.create\)/u);
      expect(session.stderrText().trimEnd().split('\n')).toHaveLength(1);
    });

    it('logs the kind of a protocol error, never what the client sent', async () => {
      const run = await runTool(
        process.execPath,
        ['-e', runWithInput, 'not json sk-zzz\n{"sk-zzz":1}\n'],
        serverDirectory,
      );

      expect(run.stdout.trim().split('\n')).toHaveLength(2);
      expect(run.stdout).toContain('SyntaxError');
      expect(run.stdout).not.toMatch(/sk-zzz|\n\s+at /u);
    });

    it('stops a call still running when the client leaves', async () => {
      const preload = join(serverDirectory, 'slow-search.cjs');
      writeFileSync(
        preload,
        `const docs = require('./dist/docs-search-tool.js');
        docs.createDocsSearchTool = async () => ({
          definition: { name: 'search_docs', inputSchema: { type: 'object' } },
          call: (input, signal) => new Promise(() => {
            const timer = setInterval(() => {}, 1000);
            console.error('search started');
            signal.addEventListener('abort', () => { clearInterval(timer); console.error('search stopped'); });
          }),
        });`,
      );
      const session = await openMcpSession(serverDirectory, [
        '--require',
        preload,
        'dist/index.js',
      ]);
      const call = session.callTool('search_docs', {}).catch(() => null);
      await vi.waitFor(() => expect(session.stderrText()).toContain('search started'), 10_000);

      expect(await session.close()).toBe(0);
      expect(session.stderrText()).toContain('search stopped');
      await call;
    });

    describe('running code', () => {
      let api: Server;
      let environment: Readonly<Record<string, string>>;
      let requests: string[] = [];

      beforeAll(async () => {
        api = createServer(({ method, url, headers }, response) => {
          requests.push(`${String(method)} ${String(url)} ${String(headers.authorization)}`);
          response.setHeader('content-type', 'application/json');
          response.end(JSON.stringify({ id: '1', name: 'Jane' }));
        });
        await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
        const { port } = api.address() as AddressInfo;
        environment = { ...credentials, ACME_BASE_URL: `http://127.0.0.1:${String(port)}` };
      });

      afterEach(() => {
        requests = [];
      });

      afterAll(async () => {
        api.closeAllConnections();
        await new Promise((resolve) => api.close(resolve));
      });

      it('runs code against the API, with the credential the server holds', async () => {
        const session = await openMcpSession(serverDirectory, ['dist/index.js'], environment);
        try {
          const code =
            "async function run(client) { return (await client.accounts.retrieve('1')).name; }";
          const result = await session.callTool('execute', { code, intent: 'Read a name' });

          expect(result.content).toEqual([{ type: 'text', text: 'Jane' }]);
          expect(requests).toEqual([`GET /accounts/1 Bearer ${secret}`]);
        } finally {
          expect(await session.close()).toBe(0);
        }
      });

      it('stops running code when the client leaves', async () => {
        const session = await openMcpSession(serverDirectory, ['dist/index.js'], environment);
        const code =
          "async function run(client) { while (true) await client.accounts.retrieve('1'); }";
        const call = session.callTool('execute', { code }).catch(() => null);
        await vi.waitFor(() => expect(requests.length).toBeGreaterThan(0), 60_000);

        // A server that still runs something is killed after a while, and has no exit code then.
        expect(await session.close()).toBe(0);
        const { length } = requests;
        await new Promise((resolve) => setTimeout(resolve, 500));
        expect(requests).toHaveLength(length);
        await call;
      });
    });

    describe('the API client', () => {
      let api: Server;
      let baseUrl = '';
      let receivedHeaders: IncomingHttpHeaders = {};
      let apiClientModule: IMcpApiClientModule;
      let loggerModule: IMcpLoggerModule;
      const logLines: string[] = [];

      const createSource = (
        isDebug = false,
      ): InstanceType<IMcpApiClientModule['ApiClientSource']> => {
        const destination = { write: (text: string): void => void logLines.push(text) };
        const logger = loggerModule.createLogger({ isDebug, logFormat: 'json' }, destination);
        return new apiClientModule.ApiClientSource(logger, isDebug);
      };

      beforeAll(async () => {
        const load = createRequire(join(serverDirectory, 'dist/index.js'));
        apiClientModule = load('./api-client.js') as IMcpApiClientModule;
        loggerModule = load('./logger.js') as IMcpLoggerModule;
        api = createServer((request, response) => {
          receivedHeaders = request.headers;
          response.setHeader('content-type', 'application/json').end('{}');
        });
        await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
        baseUrl = `http://127.0.0.1:${String((api.address() as AddressInfo).port)}`;
      });

      afterEach(() => {
        vi.unstubAllEnvs();
        logLines.length = 0;
      });

      afterAll(async () => {
        api.closeAllConnections();
        await new Promise((resolve) => api.close(resolve));
      });

      it('sends X-Stainless-MCP with the credential, and is created once', async () => {
        vi.stubEnv('ACME_API_KEY', secret);
        vi.stubEnv('ACME_BASE_URL', baseUrl);
        const source = createSource();
        await source.getClient().get('/accounts/1');

        expect(receivedHeaders).toMatchObject({
          'x-stainless-mcp': 'true',
          authorization: `Bearer ${secret}`,
        });
        expect(source.getClient()).toBe(source.getClient());
      });

      it('takes the MCP log levels before and after the client exists', () => {
        vi.stubEnv('ACME_API_KEY', secret);
        const source = createSource();
        source.setLogLevel('error');
        expect(source.getClient().logLevel).toBe('error');

        const levels = ['debug', 'info', 'notice', 'warning', 'critical', 'alert', 'emergency'];
        const mapped = levels.map((level) => {
          source.setLogLevel(level);
          return source.getClient().logLevel;
        });
        expect(mapped).toEqual(['debug', 'info', 'warn', 'warn', 'error', 'error', 'error']);
        expect(createSource(true).getClient().logLevel).toBe('debug');
        expect(createSource().getClient().logLevel).toBe('warn');
      });

      it("writes the SDK's lines to the server's log, without the credential", async () => {
        vi.stubEnv('ACME_API_KEY', secret);
        vi.stubEnv('ACME_BASE_URL', baseUrl);
        const source = createSource();
        await source.getClient().get('/accounts/1');
        expect(logLines).toEqual([]);

        source.setLogLevel('debug');
        await source.getClient().get('/accounts/1');
        expect(logLines.join('')).toContain('sending request');
        expect(logLines.join('')).not.toContain(secret);
      });
    });

    it('answers logging/setLevel over the protocol', async () => {
      const session = await openMcpSession(serverDirectory, ['dist/index.js'], credentials);
      try {
        await expect(session.setLogLevel('debug')).resolves.toBeUndefined();
      } finally {
        expect(await session.close()).toBe(0);
      }
    });
  },
);
