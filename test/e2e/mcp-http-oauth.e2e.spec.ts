import { rmSync } from 'node:fs';
import { join } from 'node:path';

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

const envsHeader = 'x-stainless-mcp-client-envs';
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
        oauth:
          '{ oauth_resource_metadata: { authorization_servers: [https://auth.acme.example], scopes_supported: [accounts:read] } }',
        flow: '{ oauth_authorization_flow: { token_url: https://auth.acme.example/token } }',
        plain: 'true',
      };
      for (const [name, value] of Object.entries(settings)) {
        await buildMcpFixtureSdk(join(scratchRoot, name), `, options: { mcp_server: ${value} }`);
        await installMcpServer(toServerDirectory(name));
      }
      api = await startMcpFakeApi();
      environment = { ACME_API_KEY: 'sk-secret-operator', ACME_BASE_URL: api.url };
    }, testTimeoutMs);

    afterEach(async () => {
      await Promise.all(servers.splice(0).map((server) => server.kill()));
      api.credentials.length = 0;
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
