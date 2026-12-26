import {
  type AuthRequest,
  AuthorizationError,
  authorizationErrorRedirect,
  CimdFetchError,
} from '@cloudflare/workers-oauth-provider';

import {
  ApiTokenError,
  callbackPath,
  createSignInAddress,
  createVerifier,
  logProviderFailure,
  requestToken,
} from './api-authorization';
import { mcpPaths } from './mcp-handler';
import { createConsentPage, createHomePage, createProblemPage, fieldPrefix } from './pages';
import type { AuthorizationFlow, Env, ServerConfig, SignIn } from './types';

/** The path of the page on which a user signs in. */
export const authorizePath = '/authorize';

/** How many bytes the form of that page may send. */
const formBytes = 64 * 1024;

/** A problem to tell the user of, in words for the page. */
class PageProblem extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

/**
 * Creates the handler of the pages: the home page, the one on which a user signs in, and where the API's authorization
 * server sends the user back to.
 */
export function createPageHandler(config: ServerConfig): ExportedHandler<Env> {
  return {
    fetch: async (request, env): Promise<Response> => {
      try {
        return await answerPage(request, env, config);
      } catch (error) {
        return answerProblem(error);
      }
    },
  };
}

async function answerPage(request: Request, env: Env, config: ServerConfig): Promise<Response> {
  const { pathname, origin } = new URL(request.url);
  const { authorizationFlow: flow } = config;
  const route = `${request.method} ${pathname}`;
  if (route === 'GET /') {
    return createHomePage(`${origin}${mcpPaths[0]}`);
  }
  if (route === `GET ${authorizePath}`) {
    return askForConsent(request, env, config);
  }
  if (route === `POST ${authorizePath}`) {
    return readDecision(request, env, config);
  }
  if (flow !== null && route === `GET ${callbackPath}`) {
    return finishFlow(request, env, flow);
  }
  throw new PageProblem('There is nothing at this address.', 404);
}

/** Says what went wrong. The client is told only when it is known where it is. */
function answerProblem(error: unknown): Response {
  if (error instanceof AuthorizationError) {
    return error.redirectTo === undefined ?
        createProblemPage(`${error.description} Start again from your assistant.`, 400)
      : redirect(error.redirectTo);
  }
  if (error instanceof CimdFetchError) {
    return createProblemPage('The app that asks could not be checked. Start again from it.', 400);
  }
  if (error instanceof PageProblem) {
    return createProblemPage(error.message, error.status);
  }
  if (error instanceof ApiTokenError) {
    return createProblemPage(
      `${error.message} Start again from your assistant. Whoever runs this server finds the reason in its log.`,
      500,
    );
  }
  throw error;
}

function redirect(address: string, headers = new Headers()): Response {
  headers.set('location', address);
  headers.set('cache-control', 'no-store');
  return new Response(null, { status: 302, headers });
}

/** Shows who asks, and the fields to fill in. */
async function askForConsent(request: Request, env: Env, config: ServerConfig): Promise<Response> {
  const { OAUTH_PROVIDER: provider } = env;
  if (config.authorizationFlow !== null) {
    requireClientId(env);
  }
  const authRequest = await provider.parseAuthRequest(request);
  if (authRequest.codeChallenge === undefined) {
    // The provider asks it only of a client without a secret, and MCP of every one.
    const problem = 'Use PKCE: send a code_challenge.';
    return redirect(authorizationErrorRedirect(authRequest, 'invalid_request', problem));
  }
  const client = await provider.describeConsent(authRequest);
  const { handle, headers } = await provider.beginConsent(authRequest);
  return createConsentPage({
    client,
    handle,
    headers,
    properties: config.clientProperties,
    redirectUri: authRequest.redirectUri,
    apiScopes: config.authorizationFlow?.scopes ?? null,
  });
}

function requireClientId({ OAUTH_CLIENT_ID: clientId = '' }: Env): string {
  if (clientId === '') {
    throw new PageProblem(
      'This server is not set up yet. Whoever runs it has to give it the secret OAUTH_CLIENT_ID.',
      500,
    );
  }
  return clientId;
}

/** Does what the user decided. The request that is allowed is the one the page was made for, never one of the form. */
async function readDecision(request: Request, env: Env, config: ServerConfig): Promise<Response> {
  const { OAUTH_PROVIDER: provider } = env;
  const length = request.headers.get('content-length');
  if (length === null || Number(length) > formBytes) {
    throw new PageProblem('What you sent is too long.', 413);
  }
  const form = await request.formData();
  const handle = String(form.get('handle'));
  if (form.get('decision') !== 'allow') {
    const { redirectTo, headers } = await provider.denyConsent(request, handle);
    return redirect(redirectTo, headers);
  }
  const { authorizationFlow: flow } = config;
  // Before the consent is used up, so that the user can go back and correct the form.
  const options = readOptions(form, config);
  const { request: authRequest, headers: cookies } = await provider.approveConsent(request, handle);
  if (flow === null) {
    return issueToken(env, authRequest, { options, apiToken: null }, cookies);
  }
  const verifier = createVerifier();
  const { state, headers } = await provider.beginUpstream(authRequest, {
    data: { verifier } satisfies FlowData,
    headers: cookies,
  });
  const address = await createSignInAddress({
    flow,
    clientId: requireClientId(env),
    redirectUri: toCallbackUrl(request),
    state,
    verifier,
  });
  return redirect(address, headers);
}

/** Reads the fields the server was generated with, and no other. */
function readOptions(form: FormData, { clientProperties }: ServerConfig): Record<string, string> {
  const given = clientProperties
    .map(({ key }): [string, string] => [key, String(form.get(`${fieldPrefix}${key}`) ?? '').trim()])
    .filter(([, value]) => value !== '');
  const names = new Set(given.map(([key]) => key));
  const missing = clientProperties.filter(({ key, isRequired }) => isRequired && !names.has(key));
  if (missing.length > 0) {
    throw new PageProblem(`Go back and fill in ${missing.map(({ label }) => label).join(' and ')}.`);
  }
  if (clientProperties.length > 0 && given.length === 0) {
    throw new PageProblem('Go back and fill in at least one field.');
  }
  return Object.fromEntries(given);
}

/** What is kept while the user signs in at the API. */
interface FlowData {
  verifier: string;
}

function toCallbackUrl(request: Request): string {
  return `${new URL(request.url).origin}${callbackPath}`;
}

/** Ends the sign-in at the API: gets its token, and gives the client one of this Worker. */
async function finishFlow(request: Request, env: Env, flow: AuthorizationFlow): Promise<Response> {
  const { request: authRequest, data, headers } = await env.OAUTH_PROVIDER.finishUpstream<FlowData>(request);
  const { searchParams } = new URL(request.url);
  const code = searchParams.get('code');
  if (code === null) {
    const error = nameProblem(searchParams.get('error') ?? undefined);
    return redirect(authorizationErrorRedirect(authRequest, error), headers);
  }
  const apiToken = await requestToken(flow, env, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: toCallbackUrl(request),
    code_verifier: data.verifier,
  });
  return issueToken(
    env,
    authRequest,
    { options: { [flow.option]: apiToken.accessToken }, apiToken },
    headers,
  );
}

/** Gives what the client is told when the API's authorization server sends a user back without a code. */
function nameProblem(error?: string): 'access_denied' | 'server_error' | 'temporarily_unavailable' {
  if (error === 'access_denied') {
    return error;
  }
  logProviderFailure(null, error);
  // Any other is a mistake in how this Worker is set up, of which neither the user nor the client can correct anything.
  return error === 'temporarily_unavailable' ? error : 'server_error';
}

/** Sends the client a code for a token of this Worker. */
async function issueToken(
  { OAUTH_PROVIDER: provider }: Env,
  request: AuthRequest,
  signedIn: Omit<SignIn, 'userId'>,
  headers: Headers,
): Promise<Response> {
  const userId = crypto.randomUUID();
  const { redirectTo } = await provider.completeAuthorization({
    request,
    userId,
    metadata: {},
    scope: request.scope,
    props: { ...signedIn, userId } satisfies SignIn,
  });
  return redirect(redirectTo, headers);
}
