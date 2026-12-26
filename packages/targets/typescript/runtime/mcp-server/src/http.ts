import { randomUUID } from 'node:crypto';
import {
  createServer as createHttpServer,
  type IncomingMessage,
  type Server as HttpServer,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';

import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Logger } from 'pino';

import { type CallerRules, describeCredentials, readCaller } from './caller';
import { runLimitSeconds } from './code-limits';
import { checkHost, checkOrigin, isLoopback } from './http-guard';
import { errorCodes, HttpRefusal } from './http-refusal';
import { mcpMethods } from './methods';
import { type OAuthResource, prepareOAuthResource } from './oauth-resource';
import { applyQueryOptions, type ServerOptions } from './options';
import type { CreateServer } from './server';
import {
  authorizationOptions,
  clientOptions,
  isAuthorizationFlowConfigured,
  oauthSettings,
  settingsHeaders,
} from './server-settings';

/** What one HTTP request may use. */
const httpLimits = {
  /** How many bytes its headers may have. */
  headerBytes: 16 * 1024,
  /** How long its headers may take to arrive, in milliseconds. */
  headerMilliseconds: 10_000,
  /** How long all of it may take to arrive. */
  arrivalMilliseconds: 30_000,
  /** How many bytes its body may have. */
  bodyBytes: 4 * 1024 * 1024,
  /** How long its answer may take: a run of code, with some room around it. */
  answerMilliseconds: (runLimitSeconds + 30) * 1000,
  /** How long the requests that still run may take once the server is told to stop. */
  stopMilliseconds: 25_000,
  /** How many characters of its path are logged. */
  loggedPathCharacters: 200,
};

const sessionHeader = 'mcp-session-id';

/** The headers of the protocol that a page may send. */
const protocolHeaders = [
  'accept',
  'authorization',
  'content-type',
  'last-event-id',
  'mcp-protocol-version',
  sessionHeader,
];

/** What every request is answered with. */
interface HttpContext {
  options: ServerOptions;
  rules: CallerRules;
  createServer: CreateServer;
  logger: Logger;
  /** The names in `Host` that are this server's, besides `localhost`. */
  ownNames: readonly string[];
  /** Whether `Host` is checked. It cannot be when others reach the server under a name it was not told. */
  isHostChecked: boolean;
  /** How the server describes itself to clients that have to sign in. With it, every message needs a credential. */
  oauthResource: OAuthResource | undefined;
}

/** One request, and what it is answered with. */
interface RouteContext extends HttpContext {
  path: string;
  query: URLSearchParams;
}

/**
 * Serves MCP over HTTP (Streamable HTTP), to any number of callers at once.
 *
 * Every request gets an MCP server and an API client of its own, made from what the request says of its caller, and both
 * end with it. So nothing of one caller can reach another, and any copy of this process can answer any request.
 *
 * @throws Error when it cannot listen where the options say.
 */
export async function serveOverHttp(
  options: ServerOptions,
  createServer: CreateServer,
  logger: Logger,
): Promise<void> {
  if (isAuthorizationFlowConfigured) {
    throw new Error(
      'This server was generated with oauth_authorization_flow, and only the Cloudflare Worker generated for it signs users in that way. Deploy that Worker, or use --transport=stdio.',
    );
  }
  const context: HttpContext = {
    options,
    createServer,
    logger,
    rules: {
      options: clientOptions,
      authorization: authorizationOptions,
      settingsHeaders,
      areSettingsAllowed: options.areClientHeaderOverridesAllowed,
      methodNames: mcpMethods.map(({ name }) => name),
    },
    ownNames: [
      options.host.toLowerCase(),
      ...(options.publicUrl === undefined ? [] : [new URL(options.publicUrl).hostname]),
    ],
    isHostChecked: true,
    oauthResource:
      oauthSettings === null ? undefined : prepareOAuthResource(oauthSettings, options.publicUrl),
  };
  const listener = createHttpServer(
    {
      maxHeaderSize: httpLimits.headerBytes,
      headersTimeout: httpLimits.headerMilliseconds,
      requestTimeout: httpLimits.arrivalMilliseconds,
    },
    (request, response) => {
      void answer(request, response, context);
    },
  );
  await listen(listener, options);
  stopOnSignal(listener, logger);
  context.isHostChecked = options.publicUrl !== undefined || isLocalOnly(listener);
  announce(listener, context);
}

/** Starts to listen, and waits until it does. */
async function listen(listener: HttpServer, { host, port, socket }: ServerOptions): Promise<void> {
  if (socket !== undefined && process.platform === 'win32' && !/^\\\\[.?]\\pipe\\/.test(socket)) {
    throw new Error(
      '--socket: Windows has named pipes in place of socket files. Use one, such as \\\\.\\pipe\\mcp-server, or use --port.',
    );
  }
  await new Promise<void>((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(socket === undefined ? { host, port } : { path: socket }, () => {
      listener.off('error', reject);
      resolve();
    });
  });
}

/** Whether only programs on this machine can reach the server. */
function isLocalOnly(listener: HttpServer): boolean {
  const address = listener.address() as AddressInfo | string;
  return typeof address === 'string' || isLoopback(address.address);
}

/** Says where the server listens, and who can reach it there. */
function announce(listener: HttpServer, { logger, isHostChecked, oauthResource }: HttpContext): void {
  const address = listener.address() as AddressInfo | string;
  if (typeof address === 'string') {
    logger.info(`Listening on the socket ${address}. Only programs on this machine can reach it.`);
    return;
  }
  const host = address.family === 'IPv6' ? `[${address.address}]` : address.address;
  const place = `Listening on http://${host}:${address.port}`;
  if (isLocalOnly(listener)) {
    logger.info(`${place}. Only programs on this machine can reach it.`);
  } else {
    const unchecked =
      isHostChecked ? '' : ', and without --public-url the Host header of requests is not checked';
    const shared =
      oauthResource === undefined ?
        " A caller that sends no credential uses those in this server's environment, so set none there, or let only people you trust reach the server."
      : '';
    logger.warn(`${place}, WHICH OTHER MACHINES CAN REACH${unchecked}.${shared}`);
  }
}

/** Stops at a signal: takes no more requests, lets those that run end, and cuts them off when they take too long. */
function stopOnSignal(listener: HttpServer, logger: Logger): void {
  let isStopping = false;
  const stop = (): void => {
    if (isStopping) {
      listener.closeAllConnections();
      return;
    }
    isStopping = true;
    logger.info('Stopping. Requests that still run may end. Stop the server again to cut them off.');
    // A connection whose answer has ended would otherwise be kept open for the next request.
    const idleTimer = setInterval(() => {
      listener.closeIdleConnections();
    }, 100);
    const cutTimer = setTimeout(() => {
      listener.closeAllConnections();
    }, httpLimits.stopMilliseconds);
    listener.close(() => {
      clearInterval(idleTimer);
      clearTimeout(cutTimer);
    });
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(signal, stop);
  }
}

/** Answers one request and logs it. */
async function answer(
  request: IncomingMessage,
  response: ServerResponse,
  context: HttpContext,
): Promise<void> {
  const { logger } = context;
  const startedAt = performance.now();
  const sessionId = readSessionId(request);
  const [path = '', ...query] = (request.url ?? '').split('?');
  response.setHeader(sessionHeader, sessionId);
  response.once('close', () => {
    // No header and no query, because they can hold credentials.
    logger.info(
      {
        method: request.method,
        path: path.slice(0, httpLimits.loggedPathCharacters),
        status: response.statusCode,
        milliseconds: Math.round(performance.now() - startedAt),
        sessionId,
        ...(response.writableFinished ? {} : { isCutOff: true }),
      },
      'request',
    );
  });
  try {
    await route(request, response, { ...context, path, query: new URLSearchParams(query.join('?')) });
  } catch (error) {
    if (!(error instanceof HttpRefusal)) {
      logError(logger, error);
    }
    if (error instanceof HttpRefusal && error.status === 401 && context.oauthResource !== undefined) {
      const { metadataUrl } = context.oauthResource;
      response.setHeader('www-authenticate', `Bearer resource_metadata="${metadataUrl}"`);
    }
    refuse(request, response, error);
  }
}

/** Gives the session a client says it belongs to, or a new one. It ties lines of the log together and gives no right. */
function readSessionId(request: IncomingMessage): string {
  const [given = ''] = request.headersDistinct[sessionHeader] ?? [];
  return /^[!-~]{1,128}$/.test(given) ? given : randomUUID();
}

/** Finds what a request is for, and checks that it may be asked. */
async function route(
  request: IncomingMessage,
  response: ServerResponse,
  context: RouteContext,
): Promise<void> {
  if (context.path === '/health' && request.method === 'GET') {
    response.setHeader('content-type', 'text/plain').end('OK');
    return;
  }
  if (context.oauthResource?.paths.includes(context.path) === true) {
    describeToAnyone(request, response, context.oauthResource);
    return;
  }
  if (context.path !== '/') {
    throw new HttpRefusal(404, 'There is nothing at this path. The MCP server is at /.');
  }
  if (context.isHostChecked) {
    checkHost(request.headersDistinct['host'], context.ownNames);
  }
  const origin = checkOrigin(request.headersDistinct['origin'], context.options.allowedOrigins);
  if (origin !== undefined) {
    allowOrigin(response, origin, context.rules);
    if (request.method === 'OPTIONS') {
      response.writeHead(204).end();
      return;
    }
  }
  if (request.method !== 'POST') {
    response.setHeader('allow', 'POST');
    throw new HttpRefusal(405, 'This server keeps no session, so it has no other method than POST.');
  }
  await answerMessage(request, response, context);
}

/** Gives the description of the server, also to a page of any origin: it is the same for everyone, and no secret. */
function describeToAnyone(
  request: IncomingMessage,
  response: ServerResponse,
  { document }: OAuthResource,
): void {
  response
    .setHeader('access-control-allow-origin', '*')
    .setHeader('access-control-allow-methods', 'GET')
    .setHeader('access-control-allow-headers', '*');
  if (request.method === 'OPTIONS') {
    response.writeHead(204).end();
  } else if (request.method === 'GET') {
    response.setHeader('content-type', 'application/json').end(document);
  } else {
    response.setHeader('allow', 'GET');
    throw new HttpRefusal(405, 'This path has no other method than GET.');
  }
}

/** Lets a page of an allowed origin send what the protocol needs, and read the answer. */
function allowOrigin(
  response: ServerResponse,
  origin: string,
  { options, settingsHeaders: { environment, permissions } }: CallerRules,
): void {
  const callerHeaders = options.flatMap(({ callerHeader }) => callerHeader ?? []);
  response
    .setHeader('access-control-allow-origin', origin)
    .setHeader('vary', 'Origin')
    .setHeader('access-control-allow-methods', 'POST')
    .setHeader(
      'access-control-allow-headers',
      [...protocolHeaders, ...callerHeaders, environment, permissions].join(', '),
    )
    .setHeader('access-control-expose-headers', `${sessionHeader}, www-authenticate`);
}

/** Answers one message of the protocol, with a server made for its caller. */
async function answerMessage(
  request: IncomingMessage,
  response: ServerResponse,
  { options, rules, createServer, logger, query, oauthResource }: RouteContext,
): Promise<void> {
  const caller = readCaller(request.headersDistinct, rules);
  if (caller.droppedVariables.length > 0) {
    logger.warn(
      `A caller gave variables that no caller can set, and they have no effect: ${describeNames(caller.droppedVariables)}`,
    );
  }
  if (oauthResource !== undefined && !caller.isSigned) {
    throw new HttpRefusal(401, `Sign in first. This server takes ${describeCredentials(rules)}.`);
  }
  const tools = selectTools(options, query);
  const message = await readMessage(request);
  const server = await createServer({
    tools,
    permissions: caller.permissions,
    callerOptions: caller.options,
  });
  if (response.destroyed) {
    return;
  }
  server.onerror = (error): void => {
    logError(logger, error);
  };
  const timer = setTimeout(() => {
    response.destroy();
  }, httpLimits.answerMilliseconds);
  // Also when the client leaves. That aborts the signal of a call that still runs.
  response.once('close', () => {
    clearTimeout(timer);
    server.close().catch((error: unknown) => {
      logError(logger, error);
    });
  });
  // Without a generator of session ids it keeps no session.
  const transport = new StreamableHTTPServerTransport({});
  await server.connect(transport);
  await transport.handleRequest(request, response, message);
}

/** Applies the query of a request, which can only take tools away. */
function selectTools(options: ServerOptions, query: URLSearchParams): ServerOptions['tools'] {
  let tools: ServerOptions['tools'];
  try {
    ({ tools } = applyQueryOptions(options, query));
  } catch (error) {
    throw new HttpRefusal(400, error instanceof Error ? error.message : 'The query cannot be read.');
  }
  if (tools.length === 0) {
    throw new HttpRefusal(400, 'The query leaves no tool of this server. Change tools or no_tools.');
  }
  return tools;
}

/** Names variables for the log. A caller chose the names, so only what looks like one is written, and not many. */
function describeNames(names: readonly string[]): string {
  const readable = names.filter((name) => /^[A-Za-z_]\w{0,63}$/.test(name)).slice(0, 20);
  const others = names.length - readable.length;
  return [...readable, ...(others === 0 ? [] : [`${others} more`])].join(', ');
}

/** Reads the one JSON-RPC message in a request's body. */
async function readMessage(request: IncomingMessage): Promise<object> {
  const text = await readBody(request);
  let message: unknown;
  try {
    message = JSON.parse(text);
  } catch {
    throw new HttpRefusal(400, 'The body is not JSON.', errorCodes.notJson);
  }
  if (typeof message !== 'object' || message === null || Array.isArray(message)) {
    // The protocol has no lists of messages since 2025-06-18, and with one, a request could start any number of runs.
    throw new HttpRefusal(400, 'The body must be one JSON-RPC message.', errorCodes.notARequest);
  }
  return message;
}

/** Reads a body, up to the most it may have. */
async function readBody(request: IncomingMessage): Promise<string> {
  const tooLarge = new HttpRefusal(
    413,
    `The body may have ${httpLimits.bodyBytes / 1024 / 1024} MB at most.`,
  );
  if (Number(request.headers['content-length'] ?? 0) > httpLimits.bodyBytes) {
    throw tooLarge;
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let length = 0;
    request.on('data', (chunk: Buffer) => {
      length += chunk.length;
      if (length > httpLimits.bodyBytes) {
        chunks.length = 0;
        reject(tooLarge);
      } else {
        chunks.push(chunk);
      }
    });
    request.once('end', () => {
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    request.once('error', () => {
      reject(new HttpRefusal(400, 'The request ended before its body did.'));
    });
  });
}

/** Answers a request that is refused, or that failed, with a JSON-RPC error. */
function refuse(request: IncomingMessage, response: ServerResponse, error: unknown): void {
  if (response.headersSent || response.destroyed) {
    response.destroy();
    return;
  }
  const { status, code, message } =
    error instanceof HttpRefusal ? error : (
      new HttpRefusal(500, 'The MCP server could not answer this request. Try again.')
    );
  if (!request.complete) {
    // What is left of the body is dropped, or the client may lose the answer with the connection.
    response.setHeader('connection', 'close');
    request.resume();
  }
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify({ jsonrpc: '2.0', error: { code, message }, id: null }));
}

/** Logs only the kind of an error: its message can quote what a client sent, which may be a credential. */
function logError(logger: Logger, error: unknown): void {
  logger.error({ kind: error instanceof Error ? error.name : typeof error }, 'MCP request error');
}
