import type { OAuthTokens } from '@modelcontextprotocol/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ILocalWorker, IWorkerStart } from './interfaces/i-mcp-worker.js';
import {
  beginSignIn,
  clientRedirectUrl,
  connect,
  readStorage,
  send,
  toolList,
  workerOrigin,
  WorkerUser,
} from './mcp-worker-support.js';

/** What the stand-in for the API's authorization server answers with. */
type ProviderAnswer = readonly [status: number, body: object | string];

const tokenUrl = 'https://auth.acme.example/token';
const signedIn: ProviderAnswer = [
  200,
  { access_token: 'upstream-1', refresh_token: 'renew-1', expires_in: 600 },
];

/**
 * The tests of what the generated Worker does when the API's authorization server refuses, fails or is asked twice, and
 * of how long its tokens live (F31, D196, M9 task 759).
 *
 * @param start - starts the Worker with an authorization flow, and stops it after the test.
 */
export function describeApiSignInFailures(start: (options: IWorkerStart) => ILocalWorker): void {
  describe("when the API's authorization server refuses or fails", () => {
    let worker: ILocalWorker;
    let user: WorkerUser;
    /** The addresses the Worker sent a request to. */
    const addresses: string[] = [];
    const logLines: string[] = [];
    /** Answers a token request, given its form. */
    let answerToken: (form: URLSearchParams) => ProviderAnswer | Promise<ProviderAnswer>;

    const answer = async (request: Request): Promise<Response> => {
      addresses.push(request.url);
      const [status, body] = await answerToken(new URLSearchParams(await request.text()));
      return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
        status,
        headers: status === 307 ? { location: 'https://evil.example/token' } : {},
      });
    };

    /** Comes back from the provider with the given answer. */
    const comeBack = async (parameters: Readonly<Record<string, string>>): Promise<Response> => {
      const state = (await user.allow({})).searchParams.get('state') ?? '';
      const query = new URLSearchParams({ ...parameters, state });
      return user.open(`${workerOrigin}/callback?${query.toString()}`);
    };

    const signIn = async (): Promise<void> => {
      const client = await connect(user, async () => {
        const back = await comeBack({ code: 'code-1' });
        return new URL(back.headers.get('location') ?? '');
      });
      await client.close();
    };

    /** Renews the client's token, with the refresh token it got first. */
    const renew = (): Promise<Response> =>
      user.fetch(`${workerOrigin}/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: user.tokens()?.refresh_token ?? '',
          client_id: user.clientInformation()?.client_id ?? '',
        }).toString(),
      });

    /** The lines of the log that are about an answer of the provider. */
    const listProviderLines = (): string[] =>
      logLines.filter((line) => line.includes('did not sign a user in'));

    beforeEach(() => {
      addresses.length = 0;
      logLines.length = 0;
      answerToken = (): ProviderAnswer => signedIn;
      worker = start({ answer, logLines });
      user = new WorkerUser(worker);
    });

    it('renews once for two renewals at the same moment, with a refresh token that works once', async () => {
      await signIn();
      const used = new Set<string | null>();
      answerToken = async (form): Promise<ProviderAnswer> => {
        const refreshToken = form.get('refresh_token');
        const isUsed = used.has(refreshToken);
        used.add(refreshToken);
        await new Promise((resolve) => setTimeout(resolve, 200));
        return isUsed
          ? [400, { error: 'invalid_grant' }]
          : [200, { access_token: 'upstream-2', refresh_token: 'renew-2', expires_in: 600 }];
      };
      const renewals = await Promise.all([renew(), renew()]);

      expect(renewals.map(({ status }) => status)).toEqual([200, 200]);
      expect([...used]).toEqual(['renew-1']);
      for (const renewal of renewals) {
        user.saveTokens((await renewal.json()) as OAuthTokens);
        expect((await send(user, toolList)).status).toBe(200);
      }
    });

    it('ends no sign-in that another instance has renewed meanwhile', async () => {
      await signIn();
      const storage = await worker.getKVNamespace('OAUTH_KV');
      const { keys } = await storage.list();
      const grantName = keys.find(({ name }) => name.startsWith('grant:'))?.name ?? '';
      const grant = JSON.parse((await storage.get(grantName)) ?? '') as { expiresAt: number };
      answerToken = async (): Promise<ProviderAnswer> => {
        await storage.put(grantName, JSON.stringify({ ...grant, expiresAt: grant.expiresAt + 1 }));
        return [400, { error: 'invalid_grant' }];
      };
      const refused = await renew();

      expect(refused.status).toBe(503);
      expect(await refused.json()).toMatchObject({ error: 'temporarily_unavailable' });
      expect(await readStorage(worker)).toContain('grant:');
    });

    it('keeps the sign-in when the provider is down or does not know the app', async () => {
      await signIn();
      for (const [status, body] of [
        [429, {}],
        [500, '<html>'],
        [503, { error: 'invalid_grant' }],
        [401, { error: 'invalid_client' }],
        [401, ''],
        [400, { error: 'unauthorized_client' }],
        [200, { error: 'incorrect_client_credentials' }],
      ] as const) {
        answerToken = (): ProviderAnswer => [status, body];
        const refused = await renew();
        expect([refused.status, await refused.json()], JSON.stringify([status, body])).toEqual([
          503,
          expect.objectContaining({ error: 'temporarily_unavailable' }),
        ]);
      }

      answerToken = (): ProviderAnswer => signedIn;
      expect((await renew()).status).toBe(200);
    });

    it.each<ProviderAnswer>([
      [400, { error: 'invalid_grant' }],
      // As GitHub says it.
      [200, { error: 'bad_refresh_token' }],
      [401, { error: 'invalid_token' }],
      [400, '<html>'],
    ])('asks for a new sign-in after the refusal %i %j', async (status, body) => {
      await signIn();
      answerToken = (): ProviderAnswer => [status, body];
      const refused = await renew();

      expect([refused.status, await refused.json()]).toEqual([
        400,
        expect.objectContaining({ error: 'invalid_grant' }),
      ]);
      expect(await readStorage(worker)).not.toContain('grant:');
    });

    it('follows no redirect with the secret of the app', async () => {
      await beginSignIn(user);
      answerToken = (): ProviderAnswer => [307, ''];

      expect((await comeBack({ code: 'code-1' })).status).toBe(500);
      expect(new Set(addresses)).toEqual(new Set([tokenUrl]));
    });

    it.each([
      ['invalid_client', '"error":"invalid_client"'],
      ['sk-secret-in-a-name', '"error":"other"'],
    ])('logs one line for a failed sign-in, and nothing secret (%s)', async (error, logged) => {
      await beginSignIn(user);
      answerToken = (form): ProviderAnswer => [
        401,
        {
          error,
          error_description: `sk-description ${form.get('code_verifier') ?? ''}`,
          refresh_token: 'renew-secret',
        },
      ];
      const back = await comeBack({ code: 'code-secret' });

      expect(back.status).toBe(500);
      expect(await back.text()).toContain('Whoever runs this server finds the reason in its log.');
      await vi.waitFor(() => {
        expect(listProviderLines()).toHaveLength(1);
      });
      expect(listProviderLines()[0]).toContain('"status":401');
      expect(listProviderLines()[0]).toContain(logged);
      expect(logLines.join('\n')).not.toMatch(/sk-|code-secret|renew-secret|app:secret|Basic /u);
    });

    it('logs one line for a failed renewal, and nothing secret', async () => {
      await signIn();
      const stored = [user.tokens()?.access_token ?? '', user.tokens()?.refresh_token ?? ''];
      answerToken = (): ProviderAnswer => [500, { error_description: 'sk-description' }];
      await renew();

      await vi.waitFor(() => {
        expect(listProviderLines()).toHaveLength(1);
      });
      expect(listProviderLines()[0]).toContain('"status":500');
      for (const secret of [...stored, 'sk-', 'renew-1', 'upstream-1', 'app:secret']) {
        expect(logLines.join('\n')).not.toContain(secret);
      }
    });

    it.each([
      ['access_denied', 'access_denied', 0],
      ['server_error', 'server_error', 1],
      ['temporarily_unavailable', 'temporarily_unavailable', 1],
      ['invalid_scope', 'server_error', 1],
      [null, 'server_error', 1],
    ])('tells the client what became of the sign-in: %s', async (error, told, lineCount) => {
      await beginSignIn(user);
      const back = await comeBack(error === null ? {} : { error });

      expect(back.headers.get('location')).toContain(`${clientRedirectUrl}?error=${told}`);
      // A line of the log can come a moment later.
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(listProviderLines()).toHaveLength(lineCount);
    });

    it('takes the answer of the provider once', async () => {
      await beginSignIn(user);
      const state = (await user.allow({})).searchParams.get('state') ?? '';
      const url = `${workerOrigin}/callback?code=code-1&state=${encodeURIComponent(state)}`;

      expect((await user.open(url)).status).toBe(302);
      expect((await user.open(url)).status).toBe(400);
      expect(addresses).toHaveLength(1);
    });

    it.each([
      ['30 seconds less than that of the API', 600, 569, 570],
      ['a minute at least', 20, 60, 60],
      ['an hour at most', 7200, 3600, 3600],
      ['an hour without the spare time when the API does not say', undefined, 3570, 3570],
    ])('gives a token the life of %s', async (_, seconds, least, most) => {
      answerToken = (): ProviderAnswer => [
        200,
        { access_token: 'upstream-1', refresh_token: 'renew-1', expires_in: seconds },
      ];
      await signIn();

      expect(user.tokens()?.expires_in).toBeGreaterThanOrEqual(least);
      expect(user.tokens()?.expires_in).toBeLessThanOrEqual(most);
    });

    it('gives no refresh token when the API gives none and its token ends', async () => {
      answerToken = (): ProviderAnswer => [200, { access_token: 'upstream-1', expires_in: 600 }];
      await signIn();

      expect(user.tokens()?.refresh_token).toBeUndefined();
    });

    it('renews its own token alone when that of the API never ends', async () => {
      answerToken = (): ProviderAnswer => [200, { access_token: 'upstream-1' }];
      await signIn();

      expect((await renew()).status).toBe(200);
      expect(addresses).toHaveLength(1);
    });

    it('asks without a secret when it has none, and logs that the app is refused', async () => {
      await worker.dispose();
      worker = start({ answer, logLines, bindings: { OAUTH_CLIENT_ID: 'app 1' } });
      user = new WorkerUser(worker);
      const forms: string[] = [];
      answerToken = (form): ProviderAnswer => {
        forms.push(form.toString());
        return [401, { error: 'invalid_client' }];
      };
      await expect(signIn()).rejects.toThrow();

      expect(forms).toHaveLength(1);
      expect(forms[0]).toContain('client_id=app+1');
      expect(forms[0]).not.toContain('client_secret');
      expect(user.tokens()).toBeUndefined();
      await vi.waitFor(() => {
        expect(listProviderLines()).toHaveLength(1);
      });
    });
  });
}
