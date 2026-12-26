import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { Logger } from 'pino';

import { createSearchTool } from '../../src/docs-search';
import { completeSchemas } from '../../src/endpoint-tools';
import { createSizeRefusal, parseMessage, selectTools } from '../../src/http-message';
import { httpLimits } from '../../src/http-limits';
import { HttpRefusal, refuseSettings, toErrorAnswer, TokenRefusal } from '../../src/http-refusal';
import { generatedTools, settingsHeaders } from '../../src/server-settings';
import { TokenWatch } from '../../src/token-watch';
import type { ToolKind } from '../../src/tool-selection';
import { type CreateServer, prepareToolServer, type ToolServerOptions } from '../../src/tool-server';
import { inputValidator } from './input-validator';
import { createLogger } from './logger';
import { readSignIn } from './stored-sign-in';
import type { Env, ServerConfig, SignIn } from './types';

/** The paths of the MCP server. Both speak Streamable HTTP; `/sse` is there for clients that were given that address. */
export const mcpPaths = ['/mcp', '/sse'];

/** What this Worker offers. It cannot start a program, so each method has a tool in place of the one that runs code. */
const offeredTools: readonly ToolKind[] = [...generatedTools.filter((kind) => kind !== 'code'), 'endpoints'];

const options: ToolServerOptions = {
  tools: offeredTools,
  toolFilters: [],
  permissions: {},
  customInstructionsPath: undefined,
  isDebug: false,
};

/** One request of a user who has signed in. */
interface SignedInRequest {
  request: Request;
  env: Env;
  signIn: SignIn;
}

/** Creates the handler of the MCP server's paths. The OAuth provider calls it only with a token of its own. */
export function createMcpHandler(config: ServerConfig): Required<Pick<ExportedHandler<Env>, 'fetch'>> {
  const logger = createLogger();
  let prepared: Promise<CreateServer> | undefined;
  // At the first request and not at the start of the Worker, whose time is short.
  const prepare = (): Promise<CreateServer> => (prepared ??= prepareWorkerServer(config, logger));
  return {
    fetch: async (request, env, context): Promise<Response> => {
      try {
        const signIn = readSignIn(context.props);
        if (signIn === undefined) {
          await endUnknownSignIn(request, env);
          throw new TokenRefusal();
        }
        return await answerMessage({ request, env, signIn }, prepare);
      } catch (error) {
        if (!(error instanceof HttpRefusal)) {
          // Only its kind: a message can quote what a client sent, which may be a credential.
          logger.error({ kind: error instanceof Error ? error.name : typeof error }, 'MCP request error');
        }
        return refuse(request, error);
      }
    },
  };
}

function prepareWorkerServer(config: ServerConfig, logger: Logger): Promise<CreateServer> {
  const { version, methods, readmes, endpointTools } = config;
  return prepareToolServer(options, logger, {
    version,
    offeredTools,
    loadDocsSearchTool: () => Promise.resolve(createSearchTool({ methods, readmes, pages: [] })),
    loadEndpointTools: () => Promise.resolve(completeSchemas(endpointTools)),
    // The runtime itself limits how much one instance does, and starts more of them.
    takeEndpointPlace: () => Promise.resolve(() => undefined),
    validator: inputValidator,
    credentialPlace: 'page',
  });
}

/** Answers one message of the protocol, with a server made for its caller. */
async function answerMessage(
  { request, env, signIn }: SignedInRequest,
  prepare: () => Promise<CreateServer>,
): Promise<Response> {
  const { pathname, searchParams } = new URL(request.url);
  if (!mcpPaths.includes(pathname)) {
    throw new HttpRefusal(404, `There is nothing at this path. The MCP server is at ${mcpPaths[0]}.`);
  }
  if (request.method !== 'POST') {
    throw new HttpRefusal(405, 'This server keeps no session, so it has no other method than POST.');
  }
  refuseSettings(settingsHeaders, (name) => request.headers.has(name));
  const { tools, toolFilters } = selectTools(options, searchParams);
  const message = parseMessage(await readBody(request));
  let isTokenRefused = false;
  const createServer = await prepare();
  const server = await createServer({
    tools,
    toolFilters,
    permissions: undefined,
    callerOptions: new Map(Object.entries(signIn.options)),
    caller: signIn.userId,
    // Every credential this Worker sends is the user's. The answer begins only once the call has ended, so until then
    // it can still become a 401.
    tokenWatch: new TokenWatch(null, () => (isTokenRefused = true)),
  });
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  await server.connect(transport);
  try {
    const answer = await transport.handleRequest(request, { parsedBody: message });
    if (isTokenRefused) {
      await endUselessSignIn(env, signIn);
      throw new TokenRefusal();
    }
    return answer;
  } finally {
    await server.close();
  }
}

/**
 * Ends a sign-in whose credentials the API refuses, unless a new token can be had for it. Otherwise the client would
 * refresh its own token for ever, and the user would never be asked again.
 */
async function endUselessSignIn(
  { OAUTH_PROVIDER: provider }: Env,
  { userId, apiToken }: SignIn,
): Promise<void> {
  if (typeof apiToken?.refreshToken === 'string') {
    return;
  }
  const { items } = await provider.listUserGrants(userId);
  await Promise.all(items.map(({ id }) => provider.revokeGrant(id, userId)));
}

/** Ends the sign-in of a request's token, of which this Worker cannot read what was stored. */
async function endUnknownSignIn(request: Request, { OAUTH_PROVIDER: provider }: Env): Promise<void> {
  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const summary = await provider.unwrapToken(token);
  if (summary !== null) {
    await provider.revokeGrant(summary.grantId, summary.userId);
  }
}

/** Reads a body, up to the most it may have. */
async function readBody(request: Request): Promise<string> {
  if (Number(request.headers.get('content-length') ?? 0) > httpLimits.bodyBytes) {
    throw createSizeRefusal();
  }
  const reader = request.body?.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let length = 0;
  for (let part = await reader?.read(); part?.done === false; part = await reader?.read()) {
    const chunk = part.value as Uint8Array;
    length += chunk.length;
    if (length > httpLimits.bodyBytes) {
      await reader?.cancel();
      throw createSizeRefusal();
    }
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

/** Answers a request that is refused, or that failed. A 401 also says where to sign in. */
function refuse(request: Request, error: unknown): Response {
  const { status, body } = toErrorAnswer(error);
  const headers = new Headers({ 'content-type': 'application/json' });
  if (status === 401) {
    const metadataUrl = `${new URL(request.url).origin}/.well-known/oauth-protected-resource`;
    headers.set('www-authenticate', `Bearer error="invalid_token", resource_metadata="${metadataUrl}"`);
  }
  if (status === 405) {
    headers.set('allow', 'POST');
  }
  return new Response(body, { status, headers });
}
