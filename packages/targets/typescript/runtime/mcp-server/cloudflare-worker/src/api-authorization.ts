import {
  GrantType,
  OAuthError,
  type TokenExchangeCallbackOptions,
  type TokenExchangeCallbackResult,
} from '@cloudflare/workers-oauth-provider';

import type { ApiToken, AuthorizationFlow, Env, SignIn } from './types';

/** The path the API's authorization server sends a user back to. */
export const callbackPath = '/callback';

/** The longest that a token of this Worker is good for, and the shortest that can be stored, in seconds. */
const tokenSeconds = { most: 3600, least: 60 };

/** How long before the API's token ends a new one is asked for, in seconds. */
const spareSeconds = 30;

/** Says that the API's authorization server gave no token. Its message holds nothing of the answer. */
export class ApiTokenError extends Error {
  /** @param isRefused whether the server refused what it was given, so that asking again is of no use. */
  constructor(readonly isRefused: boolean) {
    super('The authorization server of the API gave no token.');
  }
}

/** Creates the secret of one sign-in, of which the authorization server sees the hash first (PKCE). */
export function createVerifier(): string {
  return `${crypto.randomUUID()}${crypto.randomUUID()}`;
}

/** What the address of a sign-in is made of. */
export interface SignInAddressParts {
  flow: AuthorizationFlow;
  clientId: string;
  redirectUri: string;
  state: string;
  verifier: string;
}

/** Gives the address at which a user signs in to the API. */
export async function createSignInAddress(parts: SignInAddressParts): Promise<string> {
  const { flow, clientId, redirectUri, state, verifier } = parts;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const address = new URL(flow.authorizationUrl);
  const parameters = {
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    state,
    code_challenge: Buffer.from(digest).toString('base64url'),
    code_challenge_method: 'S256',
    ...(flow.scopes.length === 0 ? {} : { scope: flow.scopes.join(' ') }),
  };
  for (const [name, value] of Object.entries(parameters)) {
    address.searchParams.set(name, value);
  }
  return address.href;
}

/** The answer of a token endpoint, not checked yet. */
type TokenAnswer = Record<string, unknown>;

/**
 * Asks the API's authorization server for a token.
 *
 * @param grant what is given for it: a code, or a refresh token.
 * @throws ApiTokenError when there is none.
 */
export async function requestToken(
  { tokenUrl }: AuthorizationFlow,
  { OAUTH_CLIENT_ID: id = '', OAUTH_CLIENT_SECRET: secret }: Env,
  grant: Readonly<Record<string, string>>,
): Promise<ApiToken> {
  // The standard asks servers to take the secret in a header, and some take it in the body alone.
  const inHeader = [encodeURIComponent(id), encodeURIComponent(secret ?? '')].join(':');
  let answer =
    secret === undefined ?
      await sendTokenRequest(tokenUrl, { ...grant, client_id: id })
    : await sendTokenRequest(tokenUrl, grant, `Basic ${Buffer.from(inHeader).toString('base64')}`);
  if (secret !== undefined && isClientRefused(answer)) {
    answer = await sendTokenRequest(tokenUrl, { ...grant, client_id: id, client_secret: secret });
  }
  const { access_token: accessToken, refresh_token: refreshToken, expires_in: seconds } = answer;
  if (typeof accessToken !== 'string' || accessToken === '') {
    throw new ApiTokenError(answer['error'] === 'invalid_grant');
  }
  // Some servers write the number as a text.
  const lifetime = Number(seconds ?? Number.NaN);
  return {
    accessToken,
    refreshToken:
      typeof refreshToken === 'string' && refreshToken !== '' ?
        refreshToken
        // Without a new one, the one that was used stays good.
      : (grant['refresh_token'] ?? null),
    expiresAt: Number.isFinite(lifetime) ? Date.now() + lifetime * 1000 : null,
  };
}

/** Whether a server did not know the client, and so has not used up what it was given. */
function isClientRefused({ access_token: token, error }: TokenAnswer): boolean {
  return (
    token === undefined &&
    ['invalid_client', 'invalid_request', 'unauthorized_client', 'incorrect_client_credentials'].includes(
      String(error),
    )
  );
}

async function sendTokenRequest(
  tokenUrl: string,
  fields: Readonly<Record<string, string>>,
  authorization?: string,
): Promise<TokenAnswer> {
  try {
    const answer = await fetch(tokenUrl, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        ...(authorization === undefined ? {} : { authorization }),
      },
      body: new URLSearchParams(fields),
      // The secret goes to no other address.
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000),
    });
    const refusal: TokenAnswer = answer.status === 401 ? { error: 'invalid_client' } : {};
    return { ...refusal, ...readAnswer(await answer.text()) };
  } catch {
    throw new ApiTokenError(false);
  }
}

/** Reads the fields of an answer; none when it is a page or anything else. */
function readAnswer(text: string): TokenAnswer {
  try {
    const content: unknown = JSON.parse(text);
    return typeof content === 'object' && content !== null ? (content as TokenAnswer) : {};
  } catch {
    return {};
  }
}

/**
 * Keeps the API's token in step with the one this Worker issues: this one never outlives it, and when a client
 * refreshes this one, the API's is refreshed too.
 *
 * @throws OAuthError with `invalid_grant` when the user has to sign in again.
 */
export async function exchangeToken(
  flow: AuthorizationFlow,
  { grantType, props, env }: TokenExchangeCallbackOptions<Env>,
): Promise<TokenExchangeCallbackResult | undefined> {
  const signIn = props as SignIn;
  const { apiToken } = signIn;
  if (apiToken === null) {
    return undefined;
  }
  const { refreshToken, expiresAt } = apiToken;
  if (grantType === GrantType.AUTHORIZATION_CODE) {
    const canRefresh = refreshToken !== null || expiresAt === null;
    return { accessTokenTTL: countSeconds(apiToken), ...(canRefresh ? {} : { refreshTokenTTL: 0 }) };
  }
  if (refreshToken === null) {
    if (expiresAt === null) {
      return undefined;
    }
    throw createSignInError();
  }
  try {
    const next = await requestToken(flow, env, { grant_type: 'refresh_token', refresh_token: refreshToken });
    const options = { ...signIn.options, [flow.option]: next.accessToken };
    const newProps: SignIn = { ...signIn, options, apiToken: next };
    return { newProps, accessTokenTTL: countSeconds(next) };
  } catch (error) {
    if (!(error instanceof ApiTokenError)) {
      throw error;
    }
    throw error.isRefused ? createSignInError() : (
        new OAuthError('temporarily_unavailable', {
          description: 'The authorization server of the API gave no new token. Try again.',
          statusCode: 503,
        })
      );
  }
}

function createSignInError(): OAuthError {
  return new OAuthError('invalid_grant', { description: 'The access to the API has ended. Sign in again.' });
}

/** Gives how long a token of this Worker may live beside the API's. */
function countSeconds({ expiresAt }: ApiToken): number {
  const left = expiresAt === null ? tokenSeconds.most : Math.floor((expiresAt - Date.now()) / 1000);
  return Math.max(tokenSeconds.least, Math.min(tokenSeconds.most, left - spareSeconds));
}
