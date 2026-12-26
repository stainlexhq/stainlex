import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';
import { join } from 'node:path';

import {
  Client,
  StreamableHTTPClientTransport,
  UnauthorizedError,
} from '@modelcontextprotocol/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { resolveSuiteScratchRoot, testTimeoutMs } from './e2e-support.js';
import type { ILocalWorker } from './interfaces/i-mcp-worker.js';
import {
  buildMcpFixtureSdk,
  installMcpServer,
  isMcpInstallSkipped,
  mcpSdkOutputPath,
  mcpServerPath,
} from './mcp-server-support.js';
import {
  buildWorker,
  clientRedirectUrl,
  readBundle,
  startWorker,
  workerOrigin,
  WorkerUser,
} from './mcp-worker-support.js';

/**
 * The generated MCP server as a Cloudflare Worker (F31, D196, M9 task 759), in Cloudflare's local runtime, bundled by
 * the command that deploys it. One Worker asks for the API's credentials, and one signs users in at a stand-in for the
 * API's authorization server. No request leaves this machine.
 */

const scratchRoot = resolveSuiteScratchRoot('mcp-worker');
const toServerDirectory = (name: string): string =>
  join(scratchRoot, name, mcpSdkOutputPath, mcpServerPath);
const toWorkerDirectory = (name: string): string =>
  join(toServerDirectory(name), 'cloudflare-worker');
const apiKey = 'sk-secret-of-the-user';
const toolList = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
const flowOption =
  'oauth_authorization_flow: { authorization_url: "https://auth.acme.example/authorize?audience=api", token_url: https://auth.acme.example/token, scopes: [read, write] }';
const secrets = { OAUTH_CLIENT_ID: 'app 1', OAUTH_CLIENT_SECRET: 'app:secret' };

/** Connects the user's client, and lets the user sign in when it has to. */
async function connect(
  user: WorkerUser,
  signIn: () => Promise<URL>,
  path = '/mcp',
): Promise<Client> {
  const createTransport = (): StreamableHTTPClientTransport =>
    new StreamableHTTPClientTransport(new URL(path, workerOrigin), {
      authProvider: user,
      fetch: user.fetch,
    });
  const createClient = (): Client => new Client({ name: 'assistant', version: '1.0.0' });
  const first = createTransport();
  await expect(createClient().connect(first)).rejects.toThrow(UnauthorizedError);
  await first.finishAuth((await signIn()).searchParams);
  const client = createClient();
  await client.connect(createTransport());
  return client;
}

/** Sends one message with the user's token. */
function send(user: WorkerUser, body: string, path = '/mcp', headers = {}): Promise<Response> {
  return user.fetch(`${workerOrigin}${path}`, {
    method: 'POST',
    headers: {
      accept: 'application/json, text/event-stream',
      authorization: `Bearer ${user.tokens()?.access_token ?? ''}`,
      'content-type': 'application/json',
      ...headers,
    },
    body,
  });
}

/** Reads everything a Worker has stored, names and values. */
async function readStorage(worker: ILocalWorker): Promise<string> {
  const storage = await worker.getKVNamespace('OAUTH_KV');
  const { keys } = await storage.list();
  const values = await Promise.all(keys.map(({ name }) => storage.get(name)));
  return JSON.stringify([keys, values]);
}

describe.skipIf(isMcpInstallSkipped)(
  'the generated Cloudflare Worker (F31, D196, M9 task 759)',
  { timeout: testTimeoutMs },
  () => {
    let worker: ILocalWorker;

    beforeAll(async () => {
      rmSync(scratchRoot, { recursive: true, force: true });
      for (const [name, options] of [
        ['keys', ''],
        ['flow', `, ${flowOption}`],
      ] as const) {
        await buildMcpFixtureSdk(
          join(scratchRoot, name),
          `, options: { mcp_server: { generate_cloudflare_worker: true${options} } }`,
        );
        await installMcpServer(toServerDirectory(name));
        // This also checks the types against Cloudflare's.
        await buildWorker(toWorkerDirectory(name));
      }
    }, testTimeoutMs);

    afterEach(async () => {
      await worker.dispose();
    });

    afterAll(() => {
      rmSync(scratchRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }, testTimeoutMs);

    describe('with a page for the credentials', () => {
      let user: WorkerUser;
      const signIn = (): Promise<URL> => user.allow({ 'option.apiKey': apiKey });

      beforeEach(() => {
        worker = startWorker(toWorkerDirectory('keys'), {}, () =>
          Promise.reject(new Error('the Worker sent a request')),
        );
        user = new WorkerUser(worker);
      });

      it('sends a client without a token to sign in, under its own address', async () => {
        const answer = await send(user, toolList);

        expect(answer.status).toBe(401);
        const metadataUrl = `${workerOrigin}/.well-known/oauth-protected-resource`;
        expect(answer.headers.get('www-authenticate')).toContain(
          `resource_metadata="${metadataUrl}"`,
        );
        expect(await (await user.open(metadataUrl)).json()).toMatchObject({
          resource: workerOrigin,
          authorization_servers: [workerOrigin],
        });
      });

      it('lets a user sign in, and offers the tools but the one that runs code', async () => {
        const client = await connect(user, signIn);
        const { tools } = await client.listTools();
        const names = tools.map(({ name }) => name);

        expect(names).toContain('search_docs');
        expect(names).not.toContain('execute');
        const found = await client.callTool({
          name: 'search_docs',
          arguments: { query: 'create an account', language: 'typescript' },
        });
        expect(JSON.stringify(found)).toContain('client.accounts.create');
        expect(client.getServerVersion()).toMatchObject({ name: 'acme_api' });
        await client.close();
      });

      it('has no code tool, and nothing of the program that runs code, in its bundle', () => {
        const [script] = readBundle(toWorkerDirectory('keys'));

        expect(script?.contents).toContain('search_docs');
        expect(script?.contents).not.toMatch(/node:child_process|node:vm|DENO_PATH/u);
      });

      it('shows who asks and where the access goes, and reads no name as markup', async () => {
        await expect(connect(user, () => Promise.reject(new Error('stop')))).rejects.toThrow();
        const { page, answer } = await user.openSignIn();

        expect(page).toContain('Assistant &#60;b&#62;of&#60;/b&#62; Eve');
        expect(page).not.toContain('<b>');
        expect(page).toContain('<strong>assistant.example</strong>');
        expect(page).toMatch(/name="option\.apiKey" type="password" required/u);
        const policy = answer.headers.get('content-security-policy');
        expect(policy).toContain("default-src 'none'");
        expect(policy).toContain("frame-ancestors 'none'");
        expect(answer.headers.get('cache-control')).toBe('no-store');
      });

      it('gives nothing without a decision made on its own page', async () => {
        await expect(connect(user, () => Promise.reject(new Error('stop')))).rejects.toThrow();
        const url = user.signInUrl ?? '';
        const { handle } = await user.openSignIn();
        const allowed = { handle, decision: 'allow', 'option.apiKey': apiKey };

        // Another browser has the form, and not the cookie.
        const forged = await new WorkerUser(worker).open(url, allowed);
        expect(forged.status).toBe(400);
        const empty = await user.open(url, { handle, decision: 'allow', 'option.apiKey': ' ' });
        expect(empty.status).toBe(400);
        expect(await empty.text()).toContain('Go back and fill in Api key.');
        // The form can be corrected, and works once.
        const right = await user.open(url, allowed);
        expect(right.headers.get('location')).toContain(`${clientRedirectUrl}?code=`);
        expect((await user.open(url, allowed)).status).toBe(400);
      });

      it('tells the client when the user does not allow it', async () => {
        await expect(connect(user, () => Promise.reject(new Error('stop')))).rejects.toThrow();
        const { handle } = await user.openSignIn();
        const denied = await user.open(user.signInUrl ?? '', { handle, decision: 'deny' });

        expect(denied.headers.get('location')).toContain(
          `${clientRedirectUrl}?error=access_denied`,
        );
      });

      it('sends a user back to no address that the client did not register', async () => {
        await expect(connect(user, () => Promise.reject(new Error('stop')))).rejects.toThrow();
        const url = new URL(user.signInUrl ?? '');
        url.searchParams.set('redirect_uri', 'https://evil.example/');
        const answer = await user.open(url);

        expect(answer.status).toBe(400);
        expect(answer.headers.get('location')).toBeNull();
      });

      it('stores the credentials encrypted, and the tokens as hashes', async () => {
        await connect(user, signIn);
        const stored = await readStorage(worker);

        expect(stored).toContain('grant:');
        expect(stored).not.toContain(apiKey);
        const { access_token: accessToken, refresh_token: refreshToken } = user.tokens() ?? {};
        expect(accessToken).not.toContain(apiKey);
        expect(stored).not.toContain(accessToken);
        expect(refreshToken).toBeDefined();
        expect(stored).not.toContain(refreshToken);
      });

      it('answers one message at a time, at /mcp and at /sse', async () => {
        await connect(user, signIn, '/sse');

        for (const path of ['/mcp', '/sse', '/mcp?tools=docs']) {
          expect((await send(user, toolList, path)).status).toBe(200);
        }
        expect((await send(user, toolList, '/mcp?tools=code')).status).toBe(400);
        expect((await send(user, toolList, '/mcp/other')).status).toBe(404);
        expect((await send(user, `[${toolList}]`)).status).toBe(400);
        expect((await send(user, 'x'.repeat(4 * 1024 * 1024 + 1))).status).toBe(413);
        const authorization = `Bearer ${user.tokens()?.access_token ?? ''}`;
        const get = await user.fetch(`${workerOrigin}/mcp`, { headers: { authorization } });
        expect([get.status, get.headers.get('allow')]).toEqual([405, 'POST']);
      });

      it('refuses the headers that would change its settings (R74)', async () => {
        await connect(user, signIn);
        const variables = JSON.stringify({ ACME_BASE_URL: 'https://evil.example' });
        const answer = await send(user, toolList, '/mcp', {
          'x-stainless-mcp-client-envs': variables,
        });

        expect(answer.status).toBe(400);
        expect(await answer.text()).toContain('x-stainless-mcp-client-envs');
      });

      it('says at its own address how to use it', async () => {
        const home = await user.open(`${workerOrigin}/`);

        expect(await home.text()).toContain(`<code>${workerOrigin}/mcp</code>`);
        expect((await user.open(`${workerOrigin}/other`)).status).toBe(404);
        // It has no such page without an authorization flow.
        expect((await user.open(`${workerOrigin}/callback?code=1`)).status).toBe(404);
      });
    });

    describe("with the sign-in of the API's authorization server", () => {
      let user: WorkerUser;
      /** The forms that the token endpoint got, each with its `Authorization` header. */
      const tokenRequests: Array<Record<string, string>> = [];
      /** The answers of the token endpoint, the last of which it repeats. */
      let tokenAnswers: Array<readonly [number, object]>;

      const answerAsProvider = async (request: Request): Promise<Response> => {
        expect(`${request.method} ${request.url}`).toBe('POST https://auth.acme.example/token');
        tokenRequests.push({
          authorization: request.headers.get('authorization') ?? '',
          ...Object.fromEntries(new URLSearchParams(await request.text())),
        });
        const [status, body] = tokenAnswers[0] ?? [500, {}];
        if (tokenAnswers.length > 1) {
          tokenAnswers.shift();
        }
        return new Response(JSON.stringify(body), {
          status,
          headers: { 'content-type': 'application/json' },
        });
      };

      const start = (bindings: Readonly<Record<string, string>> = secrets): void => {
        worker = startWorker(toWorkerDirectory('flow'), bindings, answerAsProvider);
        user = new WorkerUser(worker);
      };

      /** Allows the client, signs in at the stand-in, and comes back with its code. */
      const signIn = async (browser: WorkerUser = user): Promise<URL> => {
        const providerUrl = await user.allow({});
        const state = providerUrl.searchParams.get('state') ?? '';
        const back = await browser.open(
          `${workerOrigin}/callback?code=code-1&state=${encodeURIComponent(state)}`,
        );
        const location = back.headers.get('location');
        if (location === null) {
          throw new Error(`${String(back.status)}: ${await back.text()}`);
        }
        return new URL(location);
      };

      beforeEach(() => {
        tokenRequests.length = 0;
        tokenAnswers = [
          [200, { access_token: 'upstream-1', refresh_token: 'renew-1', expires_in: '600' }],
        ];
        start();
      });

      it('runs the authorization-code flow against a fake provider and issues its own token', async () => {
        let providerUrl = new URL(workerOrigin);
        const client = await connect(user, async () => {
          providerUrl = await user.allow({});
          const state = providerUrl.searchParams.get('state') ?? '';
          const back = await user.open(`${workerOrigin}/callback?code=code-1&state=${state}`);
          return new URL(back.headers.get('location') ?? '');
        });

        expect(`${providerUrl.origin}${providerUrl.pathname}`).toBe(
          'https://auth.acme.example/authorize',
        );
        expect(Object.fromEntries(providerUrl.searchParams)).toMatchObject({
          audience: 'api',
          response_type: 'code',
          client_id: 'app 1',
          redirect_uri: `${workerOrigin}/callback`,
          scope: 'read write',
          code_challenge_method: 'S256',
        });
        const [request] = tokenRequests;
        expect(tokenRequests).toHaveLength(1);
        expect(request).toMatchObject({
          authorization: `Basic ${Buffer.from('app%201:app%3Asecret').toString('base64')}`,
          grant_type: 'authorization_code',
          code: 'code-1',
          redirect_uri: `${workerOrigin}/callback`,
        });
        expect(
          createHash('sha256')
            .update(request?.code_verifier ?? '')
            .digest('base64url'),
        ).toBe(providerUrl.searchParams.get('code_challenge'));
        // The client has tokens of the Worker, which end no later than the API's, and never sees the API's.
        const tokens = user.tokens();
        expect(JSON.stringify(tokens)).not.toMatch(/upstream|renew/u);
        expect(tokens?.expires_in).toBeLessThanOrEqual(600);
        expect(await readStorage(worker)).not.toMatch(/upstream-1|renew-1/u);
        expect((await client.listTools()).tools.length).toBeGreaterThan(0);
        await client.close();
      });

      it('asks the user first, and for no credential of the API', async () => {
        await expect(connect(user, () => Promise.reject(new Error('stop')))).rejects.toThrow();
        const { page, answer } = await user.openSignIn();

        expect(answer.status).toBe(200);
        expect(page).toContain('You sign in at Acme next.');
        expect(page).not.toContain('option.');
      });

      it('takes a code only from the browser that asked for it', async () => {
        await expect(connect(user, () => signIn(new WorkerUser(worker)))).rejects.toThrow(/^400/u);
        expect(tokenRequests).toEqual([]);
      });

      it('tells the client when the user turns back at the provider', async () => {
        await expect(connect(user, () => Promise.reject(new Error('stop')))).rejects.toThrow();
        const state = (await user.allow({})).searchParams.get('state') ?? '';
        const back = await user.open(`${workerOrigin}/callback?error=access_denied&state=${state}`);

        expect(back.headers.get('location')).toContain(`${clientRedirectUrl}?error=access_denied`);
      });

      it('sends the secret in the body to a provider that does not read the header', async () => {
        tokenAnswers.unshift([401, { error: 'invalid_client' }]);
        await connect(user, signIn);

        expect(tokenRequests).toHaveLength(2);
        expect(tokenRequests[1]).toMatchObject({
          authorization: '',
          client_id: 'app 1',
          client_secret: 'app:secret',
        });
      });

      it("renews the API's token when the client renews its own", async () => {
        await connect(user, signIn);
        tokenAnswers = [[200, { access_token: 'upstream-2', expires_in: 600 }]];
        const renew = async (): Promise<Response> => {
          const { client_id: clientId } = user.clientInformation() ?? { client_id: '' };
          return user.fetch(`${workerOrigin}/token`, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
              grant_type: 'refresh_token',
              refresh_token: user.tokens()?.refresh_token ?? '',
              client_id: clientId,
            }).toString(),
          });
        };
        const renewed = await renew();

        expect(renewed.status).toBe(200);
        expect(tokenRequests.at(-1)).toMatchObject({
          grant_type: 'refresh_token',
          refresh_token: 'renew-1',
        });
        expect(JSON.stringify(await renewed.json())).not.toContain('upstream');
        // A provider that is down ends nothing, and one that refuses ends the sign-in.
        tokenAnswers = [[500, {}]];
        expect([(await renew()).status, user.signInCount]).toEqual([503, 1]);
        tokenAnswers = [[400, { error: 'invalid_grant' }]];
        const refused = await renew();
        expect(refused.status).toBe(400);
        expect(await refused.json()).toMatchObject({ error: 'invalid_grant' });
        tokenAnswers = [[200, { access_token: 'upstream-3' }]];
        expect((await renew()).status).toBe(400);
      });

      it('says who has to finish the set-up, without the secrets', async () => {
        await worker.dispose();
        start({});
        await expect(connect(user, () => Promise.reject(new Error('stop')))).rejects.toThrow();
        const { page, answer } = await user.openSignIn();

        expect(answer.status).toBe(500);
        expect(page).toContain('OAUTH_CLIENT_ID');
      });
    });
  },
);
