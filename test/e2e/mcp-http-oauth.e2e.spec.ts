import { rmSync } from 'node:fs';
import { join } from 'node:path';

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveSuiteScratchRoot, runTool, testTimeoutMs } from './e2e-support.js';
import type { IMcpFakeApi, IMcpHttpServer } from './interfaces/i-mcp-http-server.js';
import {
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
  readHttpCommand,
} from './mcp-server-support.js';

/**
 * How the generated MCP server tells a client over HTTP where its user signs in (F31, M9 task 752). One SDK sets
 * `oauth_resource_metadata`, one `oauth_authorization_flow`, and one neither.
 */

const scratchRoot = resolveSuiteScratchRoot('mcp-http-oauth');
const toServerDirectory = (name: string): string =>
  join(scratchRoot, name, mcpSdkOutputPath, mcpServerPath);
const oauthServerDirectory = toServerDirectory('oauth');
const flowServerDirectory = toServerDirectory('flow');
const plainServerDirectory = toServerDirectory('plain');
const mixedServerDirectory = toServerDirectory('mixed');

const metadataOption =
  '{ oauth_resource_metadata: { authorization_servers: [https://auth.acme.example], scopes_supported: [accounts:read] } }';

/** An API that takes a bearer token, a key in a header or one in the query. */
const mixedCredentials: ReadonlyArray<readonly [string, string, string]> = [
  [
    'openapi.yml',
    '      scheme: bearer\nsecurity:\n  - BearerAuth: []\n',
    `      scheme: bearer
    HeaderKey: { type: apiKey, in: header, name: X-Key }
    QueryKey: { type: apiKey, in: query, name: key }
security: [{ BearerAuth: [] }, { HeaderKey: [] }, { QueryKey: [] }]
`,
  ],
  [
    'stainlex.yml',
    'auth: { security_scheme: BearerAuth } }\n',
    `nullable: true, auth: { security_scheme: BearerAuth } }
    header_key: { type: string, nullable: true, read_env: ACME_HEADER_KEY, auth: { security_scheme: HeaderKey } }
    query_key: { type: string, nullable: true, read_env: ACME_QUERY_KEY, auth: { security_scheme: QueryKey } }
    tokenizer: { type: string, read_env: ACME_TOKENIZER, default: v1, send_in_header: X-Tokenizer }
`,
  ],
];

const envsHeader = 'x-stainless-mcp-client-envs';
const permissionsHeader = 'x-stainless-mcp-client-permissions';
const retrieve = toToolCall('execute', { code: 'GET /accounts/1' });
const listTools = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });

describe.skipIf(isMcpInstallSkipped)(
  'the OAuth metadata of the generated MCP server (F31, M9 task 752)',
  { timeout: testTimeoutMs },
  () => {
    let api: IMcpFakeApi;
    let environment: Readonly<Record<string, string>>;
    const servers: IMcpHttpServer[] = [];

    beforeAll(async () => {
      rmSync(scratchRoot, { recursive: true, force: true });
      const settings = {
        oauth: metadataOption,
        flow: '{ oauth_authorization_flow: { token_url: https://auth.acme.example/token } }',
        plain: 'true',
        mixed: metadataOption,
      };
      for (const [name, value] of Object.entries(settings)) {
        await buildMcpFixtureSdk(
          join(scratchRoot, name),
          `, options: { mcp_server: ${value} }`,
          name === 'mixed' ? mixedCredentials : [],
        );
        await installMcpServer(toServerDirectory(name));
      }
      api = await startMcpFakeApi();
      environment = { ACME_API_KEY: 'sk-secret-operator', ACME_BASE_URL: api.url };
    }, testTimeoutMs);

    afterEach(async () => {
      await Promise.all(servers.splice(0).map((server) => server.kill()));
      api.credentials.length = 0;
      api.requests.length = 0;
    });

    afterAll(async () => {
      await api.close();
      rmSync(scratchRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }, testTimeoutMs);

    const publicUrl = '--public-url=https://mcp.acme.example';
    const metadataPath = '/.well-known/oauth-protected-resource';
    const metadataUrl = `https://mcp.acme.example${metadataPath}`;
    const startWithOAuth = async (options = [publicUrl]): Promise<IMcpHttpServer> => {
      const server = await startMcpHttpServer(oauthServerDirectory, options, environment);
      servers.push(server);
      return server;
    };

    it('describes itself to any page, never by the Host of the request', async () => {
      const server = await startWithOAuth();
      const headers = { host: 'evil.example', origin: 'https://evil.example' };
      const answer = await sendToMcpServer(server, {
        method: 'GET',
        path: metadataPath,
        headers,
      });

      expect(answer.status).toBe(200);
      expect(answer.headers).toMatchObject({
        'content-type': 'application/json',
        'access-control-allow-origin': '*',
      });
      expect(JSON.parse(answer.body)).toEqual({
        resource: 'https://mcp.acme.example',
        authorization_servers: ['https://auth.acme.example'],
        bearer_methods_supported: ['header'],
        scopes_supported: ['accounts:read'],
      });
      const ask = { method: 'OPTIONS', path: metadataPath, headers };
      expect((await sendToMcpServer(server, ask)).status).toBe(204);
      // The rest stays closed to that page.
      const { status, headers: refused } = await sendToMcpServer(server, {
        headers: { origin: 'https://evil.example' },
        body: retrieve,
      });
      expect(status).toBe(403);
      expect(refused).not.toHaveProperty('access-control-allow-origin');
    });

    it.each([
      ['no credential', {}],
      ['a wrong scheme', { authorization: 'Basic a2V5OnNlY3JldA==' }],
      ['a setting alone', { [envsHeader]: '{"ACME_BASE_URL":"https://evil.example"}' }],
    ])('answers 401 with its challenge to %s', async (_, headers) => {
      const server = await startWithOAuth();
      for (const body of [retrieve, listTools]) {
        const answer = await sendToMcpServer(server, { headers, body });
        expect(answer.status).toBe(401);
        expect(answer.headers['www-authenticate']).toBe(
          `Bearer resource_metadata="${metadataUrl}"`,
        );
      }
      expect(api.credentials).toEqual([]);
    });

    it('serves a caller with a credential', async () => {
      const answer = await sendToMcpServer(await startWithOAuth(), {
        headers: { authorization: 'Bearer sk-secret-jane' },
        body: retrieve,
      });

      expect(answer.body).toContain('owner:jane');
      expect(answer.headers).not.toHaveProperty('www-authenticate');
    });

    describe('a token that the API refuses', () => {
      const expired = { authorization: 'Bearer sk-secret-expired' };

      it('is answered with 401, so that the client signs in again', async () => {
        const server = await startWithOAuth();
        const answer = await sendToMcpServer(server, { headers: expired, body: retrieve });

        expect(answer.status).toBe(401);
        expect(answer.headers['www-authenticate']).toBe(
          `Bearer error="invalid_token", resource_metadata="${metadataUrl}"`,
        );
        expect(JSON.parse(answer.body)).toMatchObject({ error: { code: -32000 } });
        expect(server.log()).not.toMatch(/sk-secret|request error/u);
      });

      it('is renewed by the official client, whose call then succeeds', async () => {
        const server = await startWithOAuth();
        let token = 'sk-secret-expired';
        const client = new Client({ name: 'stainlex-test-client', version: '0.0.0' });
        await client.connect(
          new StreamableHTTPClientTransport(new URL(server.url), {
            authProvider: {
              token: (): Promise<string> => Promise.resolve(token),
              onUnauthorized: (): Promise<void> => {
                token = 'sk-secret-jane';
                return Promise.resolve();
              },
            },
          }),
        );
        const code = 'GET /accounts/1';
        const result = await client.callTool({ name: 'execute', arguments: { code } });
        await client.close();

        expect(JSON.stringify(result.content)).toContain('owner:jane');
        expect(api.credentials).toEqual(['Bearer sk-secret-expired', 'Bearer sk-secret-jane']);
      });

      it.each([
        ['retrieve_accounts', { account_id: '1' }],
        ['create_accounts', { name: 'Jane' }],
      ])('is answered with 401 through the endpoint tool %s too', async (name, input) => {
        const server = await startWithOAuth([publicUrl, '--tools=all']);
        const body = toToolCall(name, input);
        const answer = await sendToMcpServer(server, { headers: expired, body });

        expect(answer.status).toBe(401);
        expect(answer.headers['www-authenticate']).toContain('error="invalid_token"');
        expect(api.credentials).toEqual(['Bearer sk-secret-expired']);
        const jane = { authorization: 'Bearer sk-secret-jane' };
        expect((await sendToMcpServer(server, { headers: jane, body })).body).toContain(
          'owner:jane',
        );
      });

      it('has no endpoint tool repeat a write that may have been carried out', async () => {
        const { status, body } = await sendToMcpServer(
          await startWithOAuth([publicUrl, '--tools=all']),
          {
            headers: { authorization: 'Bearer sk-secret-lapsing' },
            body: toToolCall('create_accounts', { name: 'Jane' }),
          },
        );

        expect(status).toBe(200);
        expect(body).toContain('Sign in again before the next call');
        expect(body).toContain('The API answered with status 401');
        expect(api.credentials).toHaveLength(2);
      });

      it('never has a call repeated that may have changed something', async () => {
        const { status, body } = await sendToMcpServer(await startWithOAuth(), {
          headers: { authorization: 'Bearer sk-secret-expiring' },
          body: toToolCall('execute', { code: 'POST /accounts; GET /accounts/1' }),
        });

        expect(status).toBe(200);
        expect(JSON.parse(body)).toMatchObject({
          result: {
            isError: true,
            content: [
              { text: expect.stringContaining('Sign in again before the next call') as string },
              { text: expect.stringContaining('refused 401') as string },
            ],
          },
        });
        expect(api.credentials).toHaveLength(2);
      });

      it('challenges nobody for a credential that is no token of the caller', async () => {
        const plain = await startMcpHttpServer(plainServerDirectory, [], {
          ...environment,
          ACME_API_KEY: 'sk-secret-expired',
        });
        servers.push(plain);
        for (const headers of [{}, expired]) {
          const answer = await sendToMcpServer(plain, { headers, body: retrieve });
          expect(answer.status).toBe(200);
          expect(answer.body).toContain('refused 401');
        }
      });
    });

    it('tries a slow pattern of nobody who has not signed in, and of others only for a moment', async () => {
      const server = await startWithOAuth();
      const slow = { [permissionsHeader]: '{"allowed_methods":["(.*)*(.*)*(.*)*!"]}' };
      const startedAt = performance.now();
      const answers = await Promise.all(
        Array.from({ length: 50 }, (_, index) =>
          sendToMcpServer(server, {
            headers: index % 2 === 0 ? slow : { ...slow, authorization: 'Bearer made-up' },
            body: listTools,
          }),
        ),
      );

      expect(await sendToMcpServer(server, { method: 'GET', path: '/health' })).toMatchObject({
        status: 200,
      });
      expect(performance.now() - startedAt).toBeLessThan(3000);
      expect(new Set(answers.map(({ status }) => status))).toEqual(new Set([401, 400]));
    });

    describe('an API that takes several credentials', () => {
      const operator = {
        ACME_API_KEY: 'sk-secret-operator',
        ACME_HEADER_KEY: 'operator-header',
        ACME_QUERY_KEY: 'operator-query',
      };
      const startMixed = async (): Promise<IMcpHttpServer> => {
        const env = { ...operator, ACME_BASE_URL: api.url };
        const server = await startMcpHttpServer(mixedServerDirectory, [publicUrl], env);
        servers.push(server);
        return server;
      };

      it.each([
        ['a token', { authorization: 'Bearer sk-secret-jane' }, 'Bearer sk-secret-jane'],
        ['a key for a header', { 'x-acme-header-key': 'jane-header' }, 'jane-header'],
        ['a key for the query', { 'x-acme-query-key': 'jane-query' }, 'key=jane-query'],
      ])('gets %s of the caller, and nothing of the operator', async (_, headers, sent) => {
        const { status } = await sendToMcpServer(await startMixed(), { headers, body: retrieve });

        expect(status).toBe(200);
        expect(api.requests).toHaveLength(1);
        expect(api.requests[0]).toContain(sent);
        expect(api.requests[0]).not.toContain('operator');
        // It only sounds like a credential, and the server has no value of its own for it.
        expect(api.requests[0]).toContain('"x-tokenizer":"v1"');
      });

      it('takes a variable that only sounds like a credential for no sign-in', async () => {
        const headers = { [envsHeader]: '{"ACME_TOKENIZER":"v2"}' };
        const { status } = await sendToMcpServer(await startMixed(), { headers, body: retrieve });

        expect(status).toBe(401);
        expect(api.requests).toEqual([]);
      });
    });

    it('fails the build for an API that takes no bearer token', async () => {
      const codes = await buildMcpFixtureSdk(
        join(scratchRoot, 'keys'),
        `, options: { mcp_server: ${metadataOption} }`,
        [
          [
            'openapi.yml',
            '      type: http\n      scheme: bearer\n',
            '      type: apiKey\n      in: header\n      name: X-Key\n',
          ],
        ],
      );

      expect(codes).toContain('MCP/OAuthWithoutBearer');
    });

    it('says at start that the API must check the token, and starts with the command of its README', async () => {
      const options = readHttpCommand(oauthServerDirectory);
      const server = await startWithOAuth(
        options.map((option) => option.replace('--port=3000', '--port=0')),
      );

      expect(server.log()).toMatch(
        /Listening on.*passed on to the API, which must check it.*Worker/u,
      );
    });

    it('does not start without --public-url, but serves stdio as before', async () => {
      await expect(startWithOAuth([])).rejects.toThrow(/could not start.*--public-url/u);
      const { exitCode } = await runTool(process.execPath, ['dist/index.js'], oauthServerDirectory);
      expect(exitCode).toBe(0);
    });

    it('challenges nobody without oauth_resource_metadata', async () => {
      const server = await startMcpHttpServer(plainServerDirectory, [], environment);
      servers.push(server);
      const { status, headers } = await sendToMcpServer(server, {
        headers: { authorization: 'Basic a2V5OnNlY3JldA==' },
      });

      expect(status).toBe(401);
      expect(headers).not.toHaveProperty('www-authenticate');
    });

    it('does not start with oauth_authorization_flow, and names the Worker', async () => {
      const args = ['dist/index.js', '--transport=http'];
      const { exitCode, stderr } = await runTool(process.execPath, args, flowServerDirectory);

      expect(exitCode).toBe(1);
      expect(stderr).toMatch(/could not start.*oauth_authorization_flow.*Cloudflare Worker/u);
      expect(stderr.trimEnd().split('\n')).toHaveLength(1);
    });
  },
);
