import { createHash } from 'node:crypto';

import type { CustomFetch, CustomFetchOptions } from 'openid-client';

/** The app that the fake GitHub knows. */
export const githubApp = { clientId: 'github-app', clientSecret: 'a secret of the test' } as const;

/** The access token that it gives. A test looks for it where it must not be. */
export const githubToken = 'gho_token_of_the_test';

/** One answer of GitHub, as a test records it. */
export interface IRecordedAnswer {
  /** The status; `200` when left out. */
  status?: number;
  /** The headers beside the content type. */
  headers?: Record<string, string>;
  /** The JSON of the answer; a text is sent as it is. */
  body: object | string;
}

/** One call that was made. */
export interface IRecordedCall {
  /** The method and the address. */
  line: string;
  /** What was sent with it. */
  options: CustomFetchOptions;
}

/** @returns the SHA-256 of a text as base64url, the challenge of a PKCE verifier. */
function toChallenge(text: string): string {
  return createHash('sha256').update(text).digest('base64url');
}

/**
 * GitHub with recorded answers: small ones in the shapes of its public documentation, with invented people, read on
 * 2026-12-29. No call leaves the process.
 *
 * @remarks
 * - The sign-in: https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps. An error of the
 *   exchange comes in JSON:
 *   https://docs.github.com/en/apps/oauth-apps/maintaining-oauth-apps/troubleshooting-oauth-app-access-token-request-errors.
 *   Its status is not documented; this one sends the 200 that makes it hard to see.
 * - The person: https://docs.github.com/en/rest/users/users#get-the-authenticated-user, and their addresses:
 *   https://docs.github.com/en/rest/users/emails.
 * - The memberships: https://docs.github.com/en/rest/orgs/members and https://docs.github.com/en/rest/teams/members.
 */
export class FakeGithub {
  /** The calls so far. */
  readonly calls: IRecordedCall[] = [];

  /** The answers by path. A path that is not here answers 404, as GitHub does for whoever is not a member. */
  readonly answers = new Map<string, IRecordedAnswer>([
    ['/user/emails', { body: [{ email: 'anna@example.com', primary: true, verified: true }] }],
    [
      '/user',
      { body: { id: 1001, login: 'anna-example', name: 'Anna', email: 'shown@example.com' } },
    ],
  ]);

  /** The scopes that the token gets. */
  grantedScope = 'read:org,user:email';

  /** What every call fails with instead of an answer; `null` for a GitHub that is up. */
  failure: Error | null = null;

  /** The query of the last authorization address. */
  private query = new URLSearchParams();

  /** The `fetch` of a sign-in method under test. */
  readonly fetch: CustomFetch = (address, options) => {
    this.calls.push({ line: `${options.method} ${address}`, options });
    if (this.failure !== null) {
      return Promise.reject(this.failure);
    }
    const { host, pathname } = new URL(address);
    const answer =
      host === 'github.com' ? this.exchangeCode(options) : this.answerApi(pathname, options);
    const { status = 200, headers, body } = answer;
    return Promise.resolve(
      new Response(typeof body === 'string' ? body : JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
      }),
    );
  };

  /**
   * Plays the person who says yes at GitHub.
   *
   * @param address - where the admin sent the browser.
   * @returns where GitHub sends it back to. The issuer in it is not in the documentation, but GitHub has sent it since
   *   April 2026: https://github.com/orgs/community/discussions/192143.
   */
  authorize(address: string): string {
    this.query = new URL(address).searchParams;
    const back = new URL(this.query.get('redirect_uri') ?? '');
    back.searchParams.set('code', 'code-1');
    back.searchParams.set('state', this.query.get('state') ?? '');
    back.searchParams.set('iss', 'https://github.com/login/oauth');
    return back.href;
  }

  private exchangeCode({ body }: CustomFetchOptions): IRecordedAnswer {
    const form = new URLSearchParams(body as URLSearchParams);
    if (
      form.get('client_id') !== githubApp.clientId ||
      form.get('client_secret') !== githubApp.clientSecret
    ) {
      return { body: { error: 'incorrect_client_credentials' } };
    }
    const isForSender =
      form.get('code') === 'code-1' &&
      form.get('redirect_uri') === this.query.get('redirect_uri') &&
      this.query.get('code_challenge') === toChallenge(form.get('code_verifier') ?? '');
    return isForSender
      ? { body: { access_token: githubToken, scope: this.grantedScope, token_type: 'bearer' } }
      : { body: { error: 'bad_verification_code' } };
  }

  /** An answer of the API, which wants the token and the name of the caller. */
  private answerApi(path: string, { headers }: CustomFetchOptions): IRecordedAnswer {
    const { authorization, 'user-agent': userAgent } = Object.fromEntries(new Headers(headers));
    if (authorization !== `Bearer ${githubToken}`) {
      return { status: 401, body: { message: 'Requires authentication' } };
    }
    return userAgent === undefined
      ? { status: 403, body: { message: 'No user agent' } }
      : (this.answers.get(path) ?? { status: 404, body: { message: 'Not Found' } });
  }
}
