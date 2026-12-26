import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';
import { join } from 'node:path';

import { UnauthorizedError } from '@modelcontextprotocol/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { resolveSuiteScratchRoot, testTimeoutMs } from './e2e-support.js';
import { replaceOnce } from '../support/replace-once.mts';
import type { ILocalWorker, IWorkerStart } from './interfaces/i-mcp-worker.js';
import {
  buildMcpFixtureSdk,
  installMcpServer,
  isMcpInstallSkipped,
  mcpSdkOutputPath,
  mcpServerPath,
} from './mcp-server-support.js';
import { describeApiSignInFailures } from './mcp-worker-sign-in-cases.js';
import {
  beginSignIn,
  buildWorker,
  clientRedirectUrl,
  connect,
  readBundle,
  readStorage,
  send,
  startWorker,
  toolList,
  workerOrigin,
  WorkerUser,
} from './mcp-worker-support.js';

/**
 * The generated MCP server as a Cloudflare Worker (F31, D196, D199, M9 tasks 759 and 772), in Cloudflare's local runtime, bundled by
 * the command that deploys it. One Worker asks for the API's credentials, and one signs users in at a stand-in for the
 * API's authorization server. No request leaves this machine.
 */

const scratchRoot = resolveSuiteScratchRoot('mcp-worker');
const toServerDirectory = (name: string): string =>
  join(scratchRoot, name, mcpSdkOutputPath, mcpServerPath);
const toWorkerDirectory = (name: string): string =>
  join(toServerDirectory(name), 'cloudflare-worker');
const apiKey = 'sk-secret-of-the-user';
const flowOption =
  'oauth_authorization_flow: { authorization_url: "https://auth.acme.example/authorize?audience=api", token_url: https://auth.acme.example/token, scopes: [read, write&all] }';
const secrets = { OAUTH_CLIENT_ID: 'app 1', OAUTH_CLIENT_SECRET: 'app:secret' };

/**
 * The tests of the tools for each method (M9 task 772).
 *
 * @param start - starts the Worker, and stops it after the test.
 */
function describeEndpointTools(start: (options: IWorkerStart) => ILocalWorker): void {
  describe('with one tool for each method', () => {
    let user: WorkerUser;
    /** What the API was asked: the method, the address, the credential and the body. */
    const calls: string[] = [];
    let status = 200;
    /** The statuses of the next answers, before `status`. */
    let nextStatuses: number[] = [];
    const signIn = (): Promise<URL> => user.allow({ 'option.apiKey': apiKey });

    beforeEach(() => {
      calls.length = 0;
      status = 200;
      nextStatuses = [];
      const worker = start({
        answer: async (request) => {
          const credential = request.headers.get('authorization') ?? 'none';
          const body = await request.text();
          calls.push(`${request.method} ${request.url} ${credential} ${body}`.trim());
          return new Response(JSON.stringify({ id: 'acc_1', sent: credential }), {
            status: nextStatuses.shift() ?? status,
            headers: { 'content-type': 'application/json' },
          });
        },
      });
      user = new WorkerUser(worker);
    });

    it('lists endpoint tools in the worker', async () => {
      const client = await connect(user, signIn);

      expect((await client.listTools()).tools.map(({ name }) => name)).toEqual([
        'search_docs',
        'retrieve_accounts',
        'create_accounts',
      ]);
      expect(client.getInstructions()).not.toContain('execute');
      await client.close();
    });

    it("calls the API with the user's credential, and hides that in the answer", async () => {
      const client = await connect(user, signIn);
      const read = await client.callTool({
        name: 'retrieve_accounts',
        arguments: { account_id: 'acc 1' },
      });
      const written = await client.callTool({
        name: 'create_accounts',
        arguments: { name: 'Jane' },
      });

      expect(calls).toEqual([
        `GET https://api.acme.example/accounts/acc%201 Bearer ${apiKey}`,
        `POST https://api.acme.example/accounts Bearer ${apiKey} {"name":"Jane"}`,
      ]);
      expect(JSON.stringify(read)).toContain('acc_1');
      expect(written.isError).not.toBe(true);
      expect(JSON.stringify([read, written])).not.toContain(apiKey);
      await client.close();
    });

    it('sends nothing for arguments that do not fit, or that leave the path', async () => {
      const client = await connect(user, signIn);
      for (const input of [
        {},
        { account_id: 1 },
        { account_id: 'a', other: 1 },
        { account_id: '..' },
      ]) {
        const { isError } = await client.callTool({
          name: 'retrieve_accounts',
          arguments: input,
        });
        expect(isError, JSON.stringify(input)).toBe(true);
      }

      expect(calls).toEqual([]);
      await client.close();
    });

    it('narrows the list by the query, and never widens it (R83)', async () => {
      await connect(user, signIn);
      const list = async (query: string): Promise<string[]> => {
        const answer = await send(user, toolList, `/mcp?${query}`);
        return [...(await answer.text()).matchAll(/"name":"([a-z_]+)","description"/gu)].map(
          ([, name = '']) => name,
        );
      };

      expect(await list('operation=read')).toEqual(['search_docs', 'retrieve_accounts']);
      expect(await list('tools=all,code&no_operation=read')).toEqual([
        'search_docs',
        'create_accounts',
      ]);
      expect((await send(user, toolList, '/mcp?tag=none')).status).toBe(400);
    });

    it('repeats no write that may have taken effect, when the API then refuses the credential', async () => {
      const client = await connect(user, signIn);
      // The API client sends the request again after a 500.
      nextStatuses = [500, 401];
      const result = await client.callTool({
        name: 'create_accounts',
        arguments: { name: 'Jane' },
      });

      expect(calls).toHaveLength(2);
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result)).toContain('Some requests of this call may have taken effect');
      expect(user.signInCount).toBe(1);
      await client.close();
    });

    it('asks the user again when the API refuses the credential (R79)', async () => {
      const client = await connect(user, signIn);
      status = 401;
      const call = JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'retrieve_accounts', arguments: { account_id: 'a' } },
      });
      const refused = await send(user, call);

      expect(refused.status).toBe(401);
      expect(refused.headers.get('www-authenticate')).toBe(
        `Bearer error="invalid_token", resource_metadata="${workerOrigin}/.well-known/oauth-protected-resource"`,
      );
      // Renewing the token would bring back the same credential, so the client has to open the page.
      await expect(client.listTools()).rejects.toThrow(UnauthorizedError);
      expect(user.signInCount).toBe(2);
    });
  });
}

describe.skipIf(isMcpInstallSkipped)(
  'the generated Cloudflare Worker (F31, D196, D199, M9 tasks 759 and 772)',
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
        worker = startWorker(toWorkerDirectory('keys'), {
          answer: () => Promise.reject(new Error('the Worker sent a request')),
        });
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
        await beginSignIn(user);
        const { page, answer } = await user.openSignIn();

        expect(page).toContain('Assistant &#60;b&#62;of&#60;/b&#62; Eve');
        expect(page).not.toContain('<b>');
        expect(page).toContain('<strong>assistant.example</strong>');
        expect(page).toMatch(/name="option\.apiKey" type="password" required/u);
        const policy = answer.headers.get('content-security-policy');
        expect(policy).toContain("default-src 'none'");
        expect(policy).toContain("frame-ancestors 'none'");
        expect(policy).toContain("form-action 'self' https://assistant.example");
        expect(answer.headers.get('cache-control')).toBe('no-store');
      });

      it('gives nothing without a decision made on its own page', async () => {
        await beginSignIn(user);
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
        await beginSignIn(user);
        const { handle } = await user.openSignIn();
        const denied = await user.open(user.signInUrl ?? '', { handle, decision: 'deny' });

        expect(denied.headers.get('location')).toContain(
          `${clientRedirectUrl}?error=access_denied`,
        );
      });

      it('sends a user back to no address that the client did not register', async () => {
        await beginSignIn(user);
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

      it('refuses a client that leaves PKCE out, also one that has a secret', async () => {
        const registered = await user.fetch(`${workerOrigin}/register`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            ...user.clientMetadata,
            token_endpoint_auth_method: 'client_secret_post',
          }),
        });
        const { client_id: clientId } = (await registered.json()) as { client_id: string };
        const parameters = new URLSearchParams({
          response_type: 'code',
          client_id: clientId,
          redirect_uri: clientRedirectUrl,
          state: 'state-1',
        });
        const answer = await user.open(`${workerOrigin}/authorize?${parameters.toString()}`);

        expect(answer.status).toBe(302);
        const location = new URL(answer.headers.get('location') ?? '');
        expect(location.href).toContain(`${clientRedirectUrl}?error=invalid_request`);
        expect(location.searchParams.get('state')).toBe('state-1');
      });

      it('sends a page asked for over plain HTTP to HTTPS, and answers nothing else there', async () => {
        const plain = workerOrigin.replace('https:', 'http:');
        const page = await user.open(`${plain}/authorize?a=1`);

        expect([page.status, page.headers.get('location')]).toEqual([
          301,
          `${workerOrigin}/authorize?a=1`,
        ]);
        expect((await user.open(`${plain}/token`, { a: '1' })).status).toBe(400);
        // `wrangler dev` has no certificate.
        expect((await user.open('http://localhost:8787/')).status).toBe(200);
      });

      it('says that the storage is missing', async () => {
        await worker.dispose();
        worker = startWorker(toWorkerDirectory('keys'), {
          answer: () => Promise.reject(new Error('the Worker sent a request')),
          hasStorage: false,
        });
        const answer = await new WorkerUser(worker).open(`${workerOrigin}/`);

        expect(answer.status).toBe(500);
        expect(await answer.text()).toContain('OAUTH_KV');
      });

      it('ends a stored sign-in whose content it cannot read, and asks for a new one', async () => {
        await worker.dispose();
        worker = startWorker(toWorkerDirectory('keys'), {
          answer: () => Promise.reject(new Error('the Worker sent a request')),
          changeScript: (script) =>
            replaceOnce(script, 'props: { ...signedIn, userId }', 'props: { apiKey: "other" }'),
        });
        user = new WorkerUser(worker);
        await expect(connect(user, signIn)).rejects.toThrow(UnauthorizedError);

        expect((await send(user, toolList)).status).toBe(401);
        expect(await readStorage(worker)).not.toContain('grant:');
      });

      it('says at its own address how to use it', async () => {
        const home = await user.open(`${workerOrigin}/`);

        expect(await home.text()).toContain(`<code>${workerOrigin}/mcp</code>`);
        expect((await user.open(`${workerOrigin}/other`)).status).toBe(404);
        // It has no such page without an authorization flow.
        expect((await user.open(`${workerOrigin}/callback?code=1`)).status).toBe(404);
      });
    });

    describeEndpointTools((options) => {
      worker = startWorker(toWorkerDirectory('keys'), options);
      return worker;
    });

    describeApiSignInFailures((options) => {
      worker = startWorker(toWorkerDirectory('flow'), { bindings: secrets, ...options });
      return worker;
    });

    describe("with the sign-in of the API's authorization server", () => {
      let user: WorkerUser;
      /** The forms that the token endpoint got, each with its `Authorization` header. */
      const tokenRequests: Array<Record<string, string>> = [];
      /** The answers of the token endpoint, the last of which it repeats. */
      let tokenAnswers: Array<readonly [number, object]>;

      /** The statuses of the API's answers, in turn, and the credentials it got. */
      let apiAnswers: number[] = [];
      const apiCredentials: string[] = [];

      const answerAsProvider = async (request: Request): Promise<Response> => {
        if (request.url.startsWith('https://api.acme.example/')) {
          apiCredentials.push(request.headers.get('authorization') ?? '');
          return Response.json({ id: 'a' }, { status: apiAnswers.shift() ?? 500 });
        }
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
        worker = startWorker(toWorkerDirectory('flow'), { bindings, answer: answerAsProvider });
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
        apiCredentials.length = 0;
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
          scope: 'read write&all',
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
        await beginSignIn(user);
        const { page, answer } = await user.openSignIn();

        expect(answer.status).toBe(200);
        expect(page).toContain('You sign in at Acme next.');
        // What the client gets, because the provider may show no page of its own (MCP's security best practices).
        expect(page).toContain('<li><code>read</code></li>');
        expect(page).toContain('<li><code>write&#38;all</code></li>');
        expect(page).not.toContain('option.');
        // The provider may send the user on to any other site before the callback.
        expect(answer.headers.get('content-security-policy')).toContain(
          "form-action 'self' https: https://assistant.example",
        );
      });

      it('takes a code only from the browser that asked for it', async () => {
        await expect(connect(user, () => signIn(new WorkerUser(worker)))).rejects.toThrow(/^400/u);
        expect(tokenRequests).toEqual([]);
      });

      it('tells the client when the user turns back at the provider', async () => {
        await beginSignIn(user);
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

      it('gets a new token of the API when the API refuses the old one, without the user (R79)', async () => {
        const client = await connect(user, signIn);
        apiAnswers = [401, 200];
        tokenAnswers = [[200, { access_token: 'upstream-2', expires_in: 600 }]];
        const result = await client.callTool({
          name: 'retrieve_accounts',
          arguments: { account_id: 'a' },
        });

        expect(result.isError).not.toBe(true);
        expect(apiCredentials).toEqual(['Bearer upstream-1', 'Bearer upstream-2']);
        expect(user.signInCount).toBe(1);
        await client.close();
      });

      it('says who has to finish the set-up, without the secrets', async () => {
        await worker.dispose();
        start({});
        await beginSignIn(user);
        const { page, answer } = await user.openSignIn();

        expect(answer.status).toBe(500);
        expect(page).toContain('OAUTH_CLIENT_ID');
      });
    });
  },
);
