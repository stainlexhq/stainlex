import { waitUntil } from 'cloudflare:workers';
import {
  GrantType,
  OAuthError,
  type TokenExchangeCallbackOptions,
  type TokenExchangeCallbackResult,
} from '@cloudflare/workers-oauth-provider';

import { createLogger } from './logger';
import { readSignIn } from './stored-sign-in';
import type { ApiToken, AuthorizationFlow, Env, SignIn } from './types';

const logger = createLogger();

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

/** The answer of a token endpoint. */
interface TokenAnswer {
  /** `null` when there was none. */
  status: number | null;
  /** Not checked yet. */
  fields: Record<string, unknown>;
  /** The error it names. */
  error: string | undefined;
}

/** The errors that may be logged by name: the standard's (RFC 6749, sections 4.1.2.1 and 5.2) and one more. Any other text could hold anything. */
const standardErrors = [
  'access_denied',
  // GitHub's word for a wrong client secret.
  'incorrect_client_credentials',
  'invalid_client',
  'invalid_grant',
  'invalid_request',
  'invalid_scope',
  'server_error',
  'temporarily_unavailable',
  'unauthorized_client',
  'unsupported_grant_type',
  'unsupported_response_type',
];

/**
 * Logs that the API's authorization server gave no token or no code. Nothing else of its answer is logged, because it can
 * hold a token, and nothing of what it was sent.
 */
export function logProviderFailure(status: number | null, error: string | undefined): void {
  const name =
    error === undefined ? null
    : standardErrors.includes(error) ? error
    : 'other';
  logger.error({ status, error: name }, 'The authorization server of the API did not sign a user in');
}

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
  // One limit for both requests: Cloudflare ends a renewal whose client has gone after 30 s.
  const signal = AbortSignal.timeout(20_000);
  let answer =
    secret === undefined ?
      await sendTokenRequest(tokenUrl, { ...grant, client_id: id }, signal)
    : await sendTokenRequest(tokenUrl, grant, signal, `Basic ${Buffer.from(inHeader).toString('base64')}`);
  if (secret !== undefined && isClientRefused(answer)) {
    answer = await sendTokenRequest(tokenUrl, { ...grant, client_id: id, client_secret: secret }, signal);
  }
  const { access_token: accessToken, refresh_token: refreshToken, expires_in: seconds } = answer.fields;
  if (typeof accessToken !== 'string' || accessToken === '') {
    logProviderFailure(answer.status, answer.error);
    throw new ApiTokenError(!isPassing(answer));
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
function isClientRefused({ fields, error = '' }: TokenAnswer): boolean {
  return (
    fields['access_token'] === undefined &&
    ['invalid_client', 'invalid_request', 'unauthorized_client', 'incorrect_client_credentials'].includes(
      error,
    )
  );
}

/** Whether a refusal can pass: the server is down or busy, or whoever runs this Worker has to correct the app. */
function isPassing({ status, error = '' }: TokenAnswer): boolean {
  return (
    status === null ||
    status === 429 ||
    status >= 500 ||
    // The last is GitHub's word for a wrong client secret.
    ['invalid_client', 'unauthorized_client', 'incorrect_client_credentials'].includes(error)
  );
}

async function sendTokenRequest(
  tokenUrl: string,
  fields: Readonly<Record<string, string>>,
  signal: AbortSignal,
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
      signal,
    });
    const { status } = answer;
    const content = readFields(await answer.text());
    // A 401 that names no error says that the client is not known.
    const { error = status === 401 ? 'invalid_client' : undefined } = content;
    return { status, fields: content, error: error === undefined ? undefined : String(error) };
  } catch {
    return { status: null, fields: {}, error: undefined };
  }
}

/** Reads the fields of an answer; none when it is a page or anything else. */
function readFields(text: string): TokenAnswer['fields'] {
  try {
    const content: unknown = JSON.parse(text);
    return typeof content === 'object' && content !== null ? (content as TokenAnswer['fields']) : {};
  } catch {
    return {};
  }
}

/** A renewal of the API's token that this instance has begun. */
interface Renewal {
  /** The access token that it replaces. */
  replaced: string;
  next: Promise<ApiToken>;
  /** When it is forgotten, in milliseconds since 1970. */
  endsAt: number;
}

/** The renewals of this instance, by sign-in. */
const renewals = new Map<string, Renewal>();

/** How long a renewal is kept: longer than the two requests it can take, and until its token is stored. */
const renewalMilliseconds = 60_000;

/**
 * Renews the API's token, once for all who ask at the same moment. Many servers take a refresh token only once, and a
 * client that makes two calls can renew twice.
 */
function renewToken(
  flow: AuthorizationFlow,
  env: Env,
  { userId, accessToken, refreshToken }: { userId: string; accessToken: string; refreshToken: string },
): Promise<ApiToken> {
  const now = Date.now();
  for (const [name, { endsAt }] of renewals) {
    if (endsAt <= now) {
      renewals.delete(name);
    }
  }
  const running = renewals.get(userId);
  if (running?.replaced === accessToken) {
    return running.next;
  }
  const next = requestToken(flow, env, { grant_type: 'refresh_token', refresh_token: refreshToken });
  const renewal: Renewal = { replaced: accessToken, next, endsAt: now + renewalMilliseconds };
  renewals.set(userId, renewal);
  // It goes on when the client that asked first has gone, because others may wait for it.
  waitUntil(
    next.catch(() => {
      // The next one who asks tries again.
      if (renewals.get(userId) === renewal) {
        renewals.delete(userId);
      }
    }),
  );
  return next;
}

/**
 * Keeps the API's token in step with the one this Worker issues: when a client renews this one, the API's is renewed too.
 * This one ends before the API's, unless that lives for less than a minute and a half. The API then refuses its own, and
 * the client is told to renew.
 *
 * @throws OAuthError with `invalid_grant` when the user has to sign in again. The library then ends the sign-in.
 */
export async function exchangeToken(
  flow: AuthorizationFlow,
  { grantType, grantId, props, env }: TokenExchangeCallbackOptions<Env>,
): Promise<TokenExchangeCallbackResult | undefined> {
  const signIn = readSignIn(props);
  if (signIn === undefined) {
    throw createSignInError();
  }
  const { userId, apiToken } = signIn;
  if (apiToken === null) {
    return undefined;
  }
  const { accessToken, refreshToken, expiresAt } = apiToken;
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
  const grantName = `grant:${userId}:${grantId}`;
  const grant = await env.OAUTH_KV.get(grantName);
  try {
    const next = await renewToken(flow, env, { userId, accessToken, refreshToken });
    const options = { ...signIn.options, [flow.option]: next.accessToken };
    const newProps: SignIn = { ...signIn, options, apiToken: next };
    return { newProps, accessTokenTTL: countSeconds(next) };
  } catch (error) {
    if (!(error instanceof ApiTokenError)) {
      throw error;
    }
    // When another instance has renewed it meanwhile, the refusal is of a token that is no longer the current one.
    if (error.isRefused && (await env.OAUTH_KV.get(grantName)) === grant) {
      throw createSignInError();
    }
    throw new OAuthError('temporarily_unavailable', {
      description: 'The authorization server of the API gave no new token. Try again.',
      statusCode: 503,
    });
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
