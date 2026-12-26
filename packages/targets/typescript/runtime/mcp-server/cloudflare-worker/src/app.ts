import OAuthProvider from '@cloudflare/workers-oauth-provider';

import { apiName } from '../../src/server-settings';
import { exchangeToken } from './api-authorization';
import { createMcpHandler, mcpPaths } from './mcp-handler';
import { authorizePath, createPageHandler } from './sign-in';
import type { Env, ServerConfig } from './types';

/** How long a sign-in lasts when nobody uses it, in seconds. Each use begins it again. */
const idleSeconds = 30 * 24 * 60 * 60;

/**
 * Creates the Worker: an MCP server that is its own OAuth server.
 *
 * A user signs in on its page, with credentials of the API or at the API's own authorization server. The MCP client gets
 * a token of this Worker, which is good here and nowhere else, and never what the user signed in with.
 */
export function createWorker(config: ServerConfig): Required<Pick<ExportedHandler<Env>, 'fetch'>> {
  const providers = new Map<string, OAuthProvider<Env>>();
  const { authorizationFlow: flow } = config;
  const apiHandler = createMcpHandler(config);
  const defaultHandler = createPageHandler(config);
  const createProvider = (origin: string): OAuthProvider<Env> =>
    new OAuthProvider<Env>({
      apiRoute: mcpPaths,
      apiHandler,
      defaultHandler,
      authorizeEndpoint: authorizePath,
      tokenEndpoint: '/token',
      clientRegistrationEndpoint: '/register',
      // A client that has a document of its own on the web needs no registration.
      clientIdMetadataDocumentEnabled: true,
      refreshTokenTTL: idleSeconds,
      refreshTokenIdleTTL: idleSeconds,
      // A token is good for the whole of this address, and for no other.
      resourceMetadata: { resource: origin, resource_name: `${apiName} MCP server` },
      ...(flow === null ? {} : { tokenExchangeCallback: (options) => exchangeToken(flow, options) }),
    });
  return {
    fetch: (request, env, context): Promise<Response> => {
      // Cloudflare sends a Worker only the requests for its own addresses, so there are few.
      const { origin } = new URL(request.url);
      const provider = providers.get(origin) ?? createProvider(origin);
      providers.set(origin, provider);
      return provider.fetch(request, env, context);
    },
  };
}
