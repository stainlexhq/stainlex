import { rmSync } from 'node:fs';
import { request as sendRequest } from 'node:http';
import { join } from 'node:path';

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { resolveSuiteScratchRoot, runTool, testTimeoutMs } from './e2e-support.js';
import type {
  IMcpAnswer,
  IMcpFakeApi,
  IMcpHttpServer,
  IMcpRequestOptions,
} from './interfaces/i-mcp-http-server.js';
import {
  connectMcpClient,
  sendToMcpServer,
  startMcpFakeApi,
  startMcpHttpServer,
  toToolCall,
} from './mcp-http-support.js';
import {
  buildMcpFixtureSdk,
  installMcpServer,
  isMcpInstallSkipped,
  mcpSdkOutputPath,
  mcpServerPath,
  seededDeno,
} from './mcp-server-support.js';

/**
 * The generated MCP server over HTTP (F31, M9 task 751): who calls, what each caller may do, who is kept out, and
 * how it stops. Its operator holds `sk-secret-operator`, and the API answers with the owner of the credential it got.
 */

const scratchRoot = resolveSuiteScratchRoot('mcp-http');
const serverDirectory = join(scratchRoot, mcpSdkOutputPath, mcpServerPath);

const envsHeader = 'x-stainless-mcp-client-envs';
const permissionsHeader = 'x-stainless-mcp-client-permissions';
const retrieve = toToolCall('execute', { code: 'GET /accounts/1' });
const create = toToolCall('execute', { code: 'POST /accounts' });
const listTools = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });

describe.skipIf(isMcpInstallSkipped)(
  'the generated MCP server over HTTP (F31, M9 task 751)',
  { timeout: testTimeoutMs },
  () => {
    let api: IMcpFakeApi;
    let environment: Readonly<Record<string, string>>;
    const servers: IMcpHttpServer[] = [];

    /** Starts a server that the suite ends, whatever becomes of the test. */
    const start = async (
      options: readonly string[] = [],
      env: Readonly<Record<string, string>> = environment,
      isSandboxReal = false,
    ): Promise<IMcpHttpServer> => {
      const server = await startMcpHttpServer(serverDirectory, options, env, isSandboxReal);
      servers.push(server);
      return server;
    };

    beforeAll(async () => {
      rmSync(scratchRoot, { recursive: true, force: true });
      await buildMcpFixtureSdk(scratchRoot, ', options: { mcp_server: true }');
      await installMcpServer(serverDirectory);
      api = await startMcpFakeApi();
      environment = {
        ACME_API_KEY: 'sk-secret-operator',
        ACME_BASE_URL: api.url,
        DENO_PATH: seededDeno,
      };
    }, testTimeoutMs);

    afterEach(async () => {
      await Promise.all(servers.splice(0).map((server) => server.kill()));
      api.credentials.length = 0;
    });

    afterAll(async () => {
      await api.close();
      rmSync(scratchRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }, testTimeoutMs);

    it('serves the official client, both tools and running code included', async () => {
      const server = await start([], environment, true);
      const client = await connectMcpClient(server.url, { 'x-acme-api-key': 'sk-secret-jane' });
      try {
        expect((await client.listTools()).tools.map(({ name }) => name)).toEqual([
          'execute',
          'search_docs',
        ]);
        expect(client.getInstructions()).toContain('Acme API');
        const docs = await client.callTool({
          name: 'search_docs',
          arguments: { query: 'account', language: 'typescript' },
        });
        expect(docs.isError).not.toBe(true);

        const code =
          "async function run(client) { return (await client.accounts.retrieve('1')).name; }";
        const result = await client.callTool({ name: 'execute', arguments: { code } });
        expect(result.content).toEqual([{ type: 'text', text: 'owner:jane' }]);
      } finally {
        await client.close();
      }
    });

    it('listens on this machine only, and says so', async () => {
      expect((await start()).log()).toMatch(/http:\/\/127\.0\.0\.1:\d+\. Only programs on this/u);
    });

    it('says when other machines can reach it, and that Host is not checked then', async () => {
      const open = await start(['--host=0.0.0.0']);
      expect(open.log()).toMatch(
        /http:\/\/0\.0\.0\.0:\d+, WHICH OTHER MACHINES CAN REACH, and without --public-url the Host header/u,
      );
      const headers = { host: 'mcp.acme.example' };
      expect((await sendToMcpServer(open, { headers, body: listTools })).status).toBe(200);

      const named = await start(['--host=0.0.0.0', '--public-url=https://mcp.acme.example']);
      expect(named.log()).not.toContain('is not checked');
      expect((await sendToMcpServer(named, { headers, body: listTools })).status).toBe(200);
      expect(
        (await sendToMcpServer(named, { headers: { host: 'evil.example' }, body: listTools }))
          .status,
      ).toBe(403);
    });

    it('answers GET and DELETE with 405, its health, and nothing else', async () => {
      const server = await start();
      for (const method of ['GET', 'DELETE', 'PUT', 'OPTIONS']) {
        const { status, headers, body } = await sendToMcpServer(server, { method });
        expect(status).toBe(405);
        expect(headers.allow).toBe('POST');
        expect(JSON.parse(body)).toMatchObject({ jsonrpc: '2.0', error: { code: -32000 } });
      }
      expect(await sendToMcpServer(server, { method: 'GET', path: '/health' })).toMatchObject({
        status: 200,
        body: 'OK',
      });
      for (const path of ['/mcp', '/.well-known/oauth-protected-resource', '//']) {
        expect((await sendToMcpServer(server, { method: 'GET', path })).status).toBe(404);
      }
    });

    it('keeps the session id of the client, or makes one up', async () => {
      const server = await start();
      const readSession = async (id?: string): Promise<string> => {
        const headers = id === undefined ? {} : { 'mcp-session-id': id };
        const answer = await sendToMcpServer(server, { headers, body: listTools });
        return String(answer.headers['mcp-session-id']);
      };

      expect(await readSession('my-session')).toBe('my-session');
      expect(await readSession('not valid')).toMatch(/^[\da-f-]{36}$/u);
      const [one, other] = [await readSession(), await readSession()];
      expect(one).not.toBe(other);
      await vi.waitFor(() => {
        expect(server.log()).toContain('"sessionId":"my-session"');
      });
    });

    describe('credentials', () => {
      const call = (server: IMcpHttpServer, headers = {}, body = retrieve): Promise<IMcpAnswer> =>
        sendToMcpServer(server, { headers, body });

      it.each([
        ['a bearer token', { authorization: 'Bearer sk-secret-jane' }],
        ['its own header', { 'x-acme-api-key': 'sk-secret-jane' }],
        ['a variable', { [envsHeader]: '{"ACME_API_KEY":"sk-secret-jane"}' }],
      ])("uses the caller's, given as %s, for that request only", async (_, headers) => {
        const server = await start();

        expect((await call(server, headers)).body).toContain('owner:jane');
        expect((await call(server)).body).toContain('owner:operator');
        expect(api.credentials).toEqual(['Bearer sk-secret-jane', 'Bearer sk-secret-operator']);
      });

      it.each([
        ['a scheme the API does not have', { authorization: 'Basic a2V5OnNlY3JldA==' }],
        ['an empty token', { 'x-acme-api-key': '' }],
        ['a token that is cut off', { authorization: 'Bearer' }],
      ])('answers 401 to %s, and calls nothing', async (_, headers) => {
        const { status, body } = await call(await start(), headers);

        expect(status).toBe(401);
        expect(body).toContain('error');
        expect(api.credentials).toEqual([]);
      });

      it('says which header to send when neither side has a credential', async () => {
        const server = await start([], { ACME_BASE_URL: api.url });

        expect((await call(server)).body).toMatch(/ACME_API_KEY.*x-acme-api-key/u);
        expect((await call(server, { 'x-acme-api-key': 'sk-secret-jane' })).body).toContain(
          'owner:jane',
        );
      });

      it('never sends a request to an address that a caller names', async () => {
        const evil = await startMcpFakeApi();
        try {
          const server = await start();
          const { body } = await call(server, {
            [envsHeader]: JSON.stringify({
              ACME_BASE_URL: evil.url,
              HTTP_PROXY: evil.url,
              ACME_LOG: 'debug',
            }),
          });

          expect(body).toContain('owner:operator');
          expect(evil.credentials).toEqual([]);
          expect(server.log()).toMatch(/no effect: ACME_BASE_URL, HTTP_PROXY, ACME_LOG/u);
          expect(server.log()).not.toContain(evil.url);
        } finally {
          await evil.close();
        }
      });
    });

    describe('permissions', () => {
      it('narrows what the operator allows, and never widens it', async () => {
        const server = await start(['--code-blocked-methods=create']);
        const run = async (permissions: object, body: string): Promise<string> =>
          (
            await sendToMcpServer(server, {
              headers: { [permissionsHeader]: JSON.stringify(permissions) },
              body,
            })
          ).body;

        expect(await run({ blocked_methods: ['retrieve'] }, retrieve)).toMatch(/no method/u);
        expect(await run({ allowed_methods: ['create'] }, create)).toMatch(/no method/u);
        expect(await run({ allowed_methods: ['.'] }, create)).toMatch(/refused 403/u);
        expect(await run({ allow_http_gets: true }, retrieve)).toContain('owner:operator');
        expect(api.credentials).toHaveLength(1);
      });

      it.each(['zzz', '{"allow_all":true}', '{"blocked_methods":["gone"]}'])(
        'refuses a header it cannot follow: %s',
        async (value) => {
          const answer = await sendToMcpServer(await start(), {
            headers: { [permissionsHeader]: value },
            body: retrieve,
          });

          expect(answer.status).toBe(400);
          expect(api.credentials).toEqual([]);
        },
      );

      it('reads neither settings header when they are turned off', async () => {
        const { body } = await sendToMcpServer(await start(['--no-client-header-overrides']), {
          headers: {
            [permissionsHeader]: 'zzz',
            [envsHeader]: '{"ACME_API_KEY":"sk-secret-jane"}',
          },
          body: retrieve,
        });

        expect(body).toContain('owner:operator');
      });

      it('takes tools away for the query, and never adds one', async () => {
        const server = await start(['--no-tools=docs']);

        expect(
          (await sendToMcpServer(server, { path: '/?tools=code', body: listTools })).body,
        ).toContain('execute');
        for (const path of ['/?tools=docs', '/?tools=other', '/?tag=read']) {
          expect((await sendToMcpServer(server, { path, body: listTools })).status).toBe(400);
        }
      });
    });

    it('keeps two callers apart over 200 mixed requests at the same time', async () => {
      const server = await start();
      const callers = [
        {
          owner: 'jane',
          other: 'john',
          headers: {
            authorization: 'Bearer sk-secret-jane',
            [permissionsHeader]: '{"allow_http_gets":true}',
          },
          canCreate: false,
        },
        {
          owner: 'john',
          other: 'jane',
          headers: { 'x-acme-api-key': 'sk-secret-john' },
          canCreate: true,
        },
      ];
      const answers = await Promise.all(
        Array.from({ length: 200 }, async (_, index) => {
          const caller = callers[index % 2];
          if (caller === undefined) {
            throw new Error('there are two callers');
          }
          const isCreate = index % 4 > 1;
          const { status, body } = await sendToMcpServer(server, {
            headers: { ...caller.headers, 'mcp-session-id': caller.owner },
            body: isCreate ? create : retrieve,
          });
          return { ...caller, isCreate, status, body };
        }),
      );

      for (const { owner, other, canCreate, isCreate, status, body } of answers) {
        expect(status).toBe(200);
        expect(body).toContain(isCreate && !canCreate ? 'refused 403' : `owner:${owner}`);
        expect(body).not.toContain(other);
        expect(body).not.toMatch(/operator|sk-secret/u);
      }
      const count = (name: string): number =>
        api.credentials.filter((credential) => credential === `Bearer sk-secret-${name}`).length;
      expect([count('jane'), count('john'), api.credentials.length]).toEqual([50, 100, 150]);
      expect(server.log()).not.toContain('sk-secret');
    });

    describe('browsers', () => {
      const origin = 'https://app.acme.example';

      it.each([
        ['a foreign origin', { origin: 'https://evil.example' }],
        ['no real origin', { origin: 'null' }],
        ['a name that was pointed to this machine', { host: 'evil.example' }],
      ])('answers 403 to %s', async (_, headers) => {
        const server = await start(['--allowed-origins', origin]);
        const answer = await sendToMcpServer(server, { headers, body: retrieve });

        expect(answer.status).toBe(403);
        expect(answer.headers).not.toHaveProperty('access-control-allow-origin');
        expect(api.credentials).toEqual([]);
      });

      it('lets a page of an allowed origin ask first, then call', async () => {
        const server = await start(['--allowed-origins', origin]);
        const ask = await sendToMcpServer(server, { method: 'OPTIONS', headers: { origin } });

        expect(ask.status).toBe(204);
        expect(ask.headers['access-control-allow-origin']).toBe(origin);
        expect(ask.headers['access-control-allow-headers']).toMatch(
          /authorization.*x-acme-api-key.*client-permissions/u,
        );
        const answer = await sendToMcpServer(server, { headers: { origin }, body: retrieve });
        expect(answer.status).toBe(200);
        expect(answer.headers['access-control-allow-origin']).toBe(origin);
      });
    });

    describe('limits', () => {
      const bigText = 'a'.repeat(5 * 1024 * 1024);

      it.each<[string, number, IMcpRequestOptions]>([
        ['a body that is not JSON', 400, { body: 'sk-secret-zzz' }],
        ['a list of messages', 400, { body: `[${retrieve},${retrieve}]` }],
        [
          'a body that says it is too long',
          413,
          { headers: { 'content-length': 5e6 }, body: bigText.slice(0, 5e6) },
        ],
        [
          'a body that turns out too long',
          413,
          { headers: { 'transfer-encoding': 'chunked' }, body: bigText },
        ],
        ['headers that are too long', 431, { headers: { 'x-long': 'a'.repeat(20_000) } }],
        [
          'text that is not said to be JSON',
          415,
          { headers: { 'content-type': 'text/plain' }, body: listTools },
        ],
      ])('refuses %s', async (_, status, options) => {
        const server = await start();
        // While a long body is still being sent, the connection may end before its answer is read.
        const answer = await sendToMcpServer(server, options).catch(() => null);

        expect(answer?.status ?? status).toBe(status);
        expect((await sendToMcpServer(server, { body: listTools })).status).toBe(200);
        expect(server.log()).not.toContain('sk-secret');
      });

      it('stops a call when its client leaves', async () => {
        const server = await start();
        const call = sendRequest({
          host: '127.0.0.1',
          port: server.port,
          method: 'POST',
          headers: {
            accept: 'application/json, text/event-stream',
            'content-type': 'application/json',
            'mcp-session-id': 'gone',
          },
        });
        call.on('error', () => undefined);
        call.end(toToolCall('execute', { code: 'wait' }));
        await vi.waitFor(() => expect(server.log()).toContain('run started'), 20_000);
        call.destroy();

        await vi.waitFor(() => expect(server.log()).toContain('run stopped'), 20_000);
        expect(server.log()).toMatch(/"sessionId":"gone","isCutOff":true/u);
      });
    });

    describe('stopping', () => {
      it('lets a running call end, takes no other, and exits with 0', async () => {
        const server = await start([], environment, true);
        const code =
          "async function run(client) { await new Promise((done) => setTimeout(done, 3000)); return (await client.accounts.retrieve('1')).name; }";
        const running = sendToMcpServer(server, { body: toToolCall('execute', { code }) });
        // Its headers arrive before the run does its work.
        await new Promise((resolve) => setTimeout(resolve, 1500));
        server.requestStop();
        await vi.waitFor(() => expect(server.log()).toContain('Stopping'), 20_000);

        await expect(sendToMcpServer(server, { body: listTools })).rejects.toThrow();
        expect((await running).body).toContain('owner:operator');
        expect(await server.waitForExit()).toBe(0);
      });

      it('cuts a running call off when it is stopped twice', async () => {
        const server = await start();
        const running = sendToMcpServer(server, {
          body: toToolCall('execute', { code: 'wait' }),
        }).catch(() => null);
        await vi.waitFor(() => expect(server.log()).toContain('run started'), 20_000);
        server.requestStop();
        await vi.waitFor(() => expect(server.log()).toContain('Stopping'), 20_000);
        server.requestStop();

        expect(await server.waitForExit()).toBe(0);
        expect(server.log()).toContain('run stopped');
        await running;
      });
    });

    it('logs one line for each request, and no credential in any', async () => {
      const server = await start(['--debug']);
      const headers = {
        authorization: 'Bearer sk-secret-jane',
        cookie: 'sid=sk-secret-cookie',
        [envsHeader]: '{"ACME_API_KEY":"sk-secret-john","ACME_API_KEYS":"sk-secret-other"}',
        [permissionsHeader]: '{"allowed_methods":["sk-secret-pattern"]}',
      };
      await sendToMcpServer(server, { path: '/?api_key=sk-secret-query', headers, body: retrieve });
      await sendToMcpServer(server, { path: '/lost?key=sk-secret-query', headers });
      const good = { authorization: 'Bearer sk-secret-jane', 'mcp-session-id': 'good' };
      await sendToMcpServer(server, { headers: good, body: retrieve });
      await vi.waitFor(() => expect(server.log()).toContain('"sessionId":"good"'));

      const lines = server
        .log()
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as Record<string, string | number>)
        .filter(({ msg }) => msg === 'request');
      expect(lines).toMatchObject([
        { method: 'POST', path: '/', status: 400 },
        { method: 'POST', path: '/lost', status: 404 },
        { method: 'POST', path: '/', status: 200, sessionId: 'good' },
      ]);
      expect(lines.every(({ milliseconds }) => typeof milliseconds === 'number')).toBe(true);
      expect(server.log()).not.toContain('sk-secret');
    });

    it('listens on a socket, or a named pipe on Windows', async () => {
      const isWindows = process.platform === 'win32';
      const socketPath = isWindows
        ? String.raw`\\.\pipe\stainlex-mcp-http-test`
        : join(scratchRoot, 's.sock');
      const server = await start([`--socket=${socketPath}`]);

      expect(server.log()).toContain('Listening on the socket');
      const answer = await sendToMcpServer({ port: 0, socketPath }, { body: listTools });
      expect(answer.status).toBe(200);
    });

    it.skipIf(process.platform !== 'win32')('says that Windows has no socket files', async () => {
      const args = ['dist/index.js', '--transport=http', '--socket=mcp.sock'];
      const { exitCode, stderr } = await runTool(process.execPath, args, serverDirectory);

      expect(exitCode).toBe(1);
      expect(stderr).toMatch(/--socket: Windows has named pipes/u);
    });

    it('does not start on a port that is taken', async () => {
      const { port } = await start();
      const args = ['dist/index.js', '--transport=http', `--port=${String(port)}`];
      const { exitCode, stderr } = await runTool(process.execPath, args, serverDirectory);

      expect(exitCode).toBe(1);
      expect(stderr).toMatch(/could not start.*EADDRINUSE/u);
      expect(stderr.trimEnd().split('\n')).toHaveLength(1);
    });
  },
);
