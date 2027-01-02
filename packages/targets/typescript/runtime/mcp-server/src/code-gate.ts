import { randomBytes, timingSafeEqual } from 'node:crypto';
import {
  createServer,
  request as sendHttp,
  type ClientRequest,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type OutgoingHttpHeaders,
  type ServerResponse,
} from 'node:http';
import { request as sendHttps } from 'node:https';
import type { AddressInfo } from 'node:net';
import { pipeline } from 'node:stream';

import { sandboxLimits } from './code-limits';
import { credentialHeaders, credentialQueryNames } from './code-settings';
import { hostFolder, securityHeader } from './code-tool-types';
import { createDecoders } from './gate-answers';
import { BodyRefusal, GateBodies } from './gate-bodies';
import type { CallPolicy } from './methods-resolver';
import { methodFieldPattern, overridingHeaderPattern, redirectStatuses } from './request-rules';
import type { SecretMask } from './secret-mask';
import { clientHeaders, type ApiClient } from './server-settings';
import type { TokenWatch } from './token-watch';

/** What the gate of one code call needs. */
export interface GateOptions {
  /** The server's own client, which holds the credentials. */
  client: ApiClient;
  /** Which calls the code may make. */
  policy: CallPolicy;
  /** Told every credential that is sent, and hides them in what comes back. */
  mask: SecretMask;
  /** Further headers that only the server's client may set, because an HTTP caller gave their values. */
  callerHeaders?: readonly string[];
  /** Told how the API answers, when an HTTP caller sent a token of its own. */
  tokenWatch?: TokenWatch | undefined;
}

/** The only way out of the sandbox: a listener on this machine that sends the calls it lets through to the API. */
export interface CodeGate {
  port: number;
  /** The base URL the sandbox's client uses. It holds the secret of this call, so no other program can use the gate. */
  url: string;
  /** Why answers were cut off after the code had their start, in words for the model. */
  problems: ReadonlySet<string>;
  /** Ends the calls still running and stops listening. */
  close: () => Promise<void>;
}

/** Why a call is not sent on, in words for the code that made it. */
class GateRefusal extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** The methods the gate knows. TRACE is not one: its answer repeats the request, credentials included. */
const knownMethods = new Set(['GET', 'HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE']);

/** Headers of the code that never go on, besides the overriding ones: those of the connection and of credentials. */
const refusedHeaderPattern =
  /^(?:connection|keep-alive|te|trailer|transfer-encoding|upgrade|expect|accept-encoding|cookie2?|(?:proxy-)?authorization|proxy-.*|x-stainlex-security)$/;

/** Headers of the API's answer that do not go to the code: those of the connection, and the session it may open. */
const refusedAnswerHeaders = new Set([
  'connection',
  'keep-alive',
  'transfer-encoding',
  'trailer',
  'upgrade',
  'proxy-authenticate',
  'proxy-connection',
  'set-cookie',
  'set-cookie2',
]);

/**
 * Opens the gate of one code call.
 *
 * The code in the sandbox is not trusted, so everything it sends is: the gate asks the policy about each request, takes
 * away any credential the code sent, adds the server's, and sends the request to the API's own host and nowhere else.
 */
export async function openCodeGate(options: GateOptions): Promise<CodeGate> {
  const secret = randomBytes(32).toString('hex');
  const running = new Set<ClientRequest>();
  const bodies = new GateBodies();
  const problems = new Set<string>();
  let isClosed = false;
  let port = 0;
  const server = createServer((request, response) => {
    const seconds = sandboxLimits.requestMilliseconds / 1000;
    const timer = setTimeout(() => {
      const reason = `The request took longer than ${seconds} ${seconds === 1 ? 'second' : 'seconds'} and was ended. Ask for less in one request.`;
      if (response.headersSent) {
        problems.add(reason);
      }
      refuse(response, new GateRefusal(504, reason));
    }, sandboxLimits.requestMilliseconds);
    response.once('close', () => {
      clearTimeout(timer);
    });
    const forward = async (): Promise<void> => {
      const target = readTarget(request, { ...options, port, secret });
      const outgoing = await buildOutgoing(request, target, options);
      const body = await bodies.read(response, target.httpMethod, readBodyHeaders(outgoing));
      // The client may have fetched a token for that, and the run or the request may be over since. Nobody waits for the
      // answer then.
      if (isClosed || response.writableEnded || response.destroyed) {
        return;
      }
      const { authorization } = outgoing.headers;
      const noteStatus = options.tokenWatch?.noteRequest(target.httpMethod, String(authorization));
      const call = send(outgoing, target, { request, body, response, mask: options.mask, problems });
      call.once('response', ({ statusCode = 0 }) => noteStatus?.(statusCode));
      running.add(call);
      call.once('close', () => running.delete(call));
    };
    forward().catch((error: unknown) => {
      refuse(response, toRefusal(error, options.mask));
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  port = (server.address() as AddressInfo).port;
  return {
    port,
    url: `http://127.0.0.1:${port}/${secret}`,
    problems,
    close: () =>
      new Promise((resolve) => {
        isClosed = true;
        server.close(() => {
          resolve();
        });
        for (const call of running) {
          call.destroy();
        }
        server.closeAllConnections();
      }),
  };
}

/** Where a request goes: the parts of the API's URL, and the path the policy judged. */
interface GateTarget {
  /** The URL of the API, without the path of a request. */
  baseUrl: URL;
  /** The path of the base URL, without a slash at its end. */
  basePath: string;
  /** The path after it, as the methods write it. */
  path: string;
  /** The query as the code sent it, without its question mark. */
  query: string;
  httpMethod: string;
  /** The start of a URL at the gate. */
  gateUrl: string;
}

/**
 * Reads where a request is to go.
 *
 * @throws GateRefusal when it does not come from this call's sandbox, is not for the API, or the policy refuses it.
 */
function readTarget(
  request: IncomingMessage,
  { client, policy, port, secret }: GateOptions & { port: number; secret: string },
): GateTarget {
  const url = request.url ?? '';
  const [, givenSecret = ''] = url.split('/', 2);
  // The host is checked too, because a page in a browser can be made to send here under a name of its own.
  if (
    !url.startsWith('/') ||
    request.headers.host !== `127.0.0.1:${port}` ||
    !isSameText(givenSecret, secret)
  ) {
    throw new GateRefusal(403, 'This address serves only the code the MCP server is running.');
  }
  const baseUrl = new URL(client.baseURL);
  const basePath = baseUrl.pathname.replace(/\/+$/, '');
  const [pathInGate = '', ...queryParts] = url.slice(secret.length + 1).split('?');
  const query = queryParts.join('?');
  const path = pathInGate.startsWith(hostFolder) ? readHostPath(pathInGate, baseUrl, basePath) : pathInGate;
  const httpMethod = request.method ?? '';
  if (!/^\/[!-~]*$/.test(path) || !/^[!-~]*$/.test(query)) {
    throw new GateRefusal(400, 'The path of a call must start with a slash and be percent-encoded.');
  }
  if (!knownMethods.has(httpMethod) || !policy.mayRun(httpMethod, path)) {
    throw new GateRefusal(
      403,
      `The permissions of this server do not allow ${httpMethod} ${path}. Use a method that they allow, or ask whoever runs the server to change --code-allowed-methods, --code-blocked-methods or --code-allow-http-gets.`,
    );
  }
  if ([...new URLSearchParams(query).keys()].some((name) => methodFieldPattern.test(name))) {
    throw new GateRefusal(
      403,
      'A call cannot choose another HTTP method in its query. Call that method itself.',
    );
  }
  return { baseUrl, basePath, path, query, httpMethod, gateUrl: `http://127.0.0.1:${port}/${secret}` };
}

/** Reads the path of a call that names its host, which must be the API's own, under its base URL. */
function readHostPath(pathInGate: string, baseUrl: URL, basePath: string): string {
  const [host = '', ...segments] = pathInGate.slice(hostFolder.length).split('/');
  const path = `/${segments.join('/')}`;
  if (host.toLowerCase() !== baseUrl.host || !path.startsWith(`${basePath}/`)) {
    throw new GateRefusal(
      403,
      `Code may call only ${baseUrl.host}${basePath}, and this call is for ${host.replace(/[^\w.:[\]-]/g, '')}. Use the methods of the client, or a path without a host.`,
    );
  }
  return path.slice(basePath.length);
}

/** What is sent to the API. */
interface OutgoingCall {
  /** The path with its query, exactly the bytes the policy judged. */
  path: string;
  headers: OutgoingHttpHeaders;
}

/** Puts the server's credentials in a request, in place of whatever the code sent as such. */
async function buildOutgoing(
  request: IncomingMessage,
  { basePath, path, query, httpMethod }: GateTarget,
  { client, mask, callerHeaders = [] }: GateOptions,
): Promise<OutgoingCall> {
  const own = await buildOwnRequest(client, { httpMethod, path, headers: request.headers });
  const ownHeaders = Object.fromEntries(own.headers);
  const isOwnHeader = matchNames([...credentialHeaders, ...Object.keys(clientHeaders), ...callerHeaders]);
  for (const [name, value] of Object.entries(ownHeaders)) {
    if (/^(?:authorization|cookie)$/.test(name) || matchNames(credentialHeaders)(name)) {
      mask.add(value);
      mask.add(value.replace(/^\S+ +/, ''));
    }
  }
  const isRefusedHeader = (name: string): boolean =>
    refusedHeaderPattern.test(name) || overridingHeaderPattern.test(name);
  const sentHeaders = Object.fromEntries(
    Object.entries(request.headers).filter(
      ([name]) => !isRefusedHeader(name.replaceAll('_', '-')) && !isOwnHeader(name),
    ),
  );
  // A body keeps the framing it came with. Without one, some of it could be read as a request of its own.
  const isChunked = request.headers['transfer-encoding'] !== undefined;
  const headers = {
    ...ownHeaders,
    ...sentHeaders,
    // An answer that is compressed all the same is decoded before the mask (`gate-answers.ts`).
    'accept-encoding': 'identity',
    ...(isChunked ? { 'transfer-encoding': 'chunked' } : {}),
  };

  const ownQuery = new URL(own.url).searchParams;
  for (const name of credentialQueryNames) {
    ownQuery.getAll(name).forEach((value) => {
      mask.add(value);
    });
  }
  const isOwnQuery = (part: string): boolean => {
    const [name = ''] = [...new URLSearchParams(part).keys()];
    return ownQuery.has(name) || credentialQueryNames.includes(name);
  };
  const fullQuery = [
    ...query.split('&').filter((part) => part !== '' && !isOwnQuery(part)),
    ownQuery.toString(),
  ]
    .filter((part) => part !== '')
    .join('&');
  return { path: `${basePath}${path}${fullQuery === '' ? '' : `?${fullQuery}`}`, headers };
}

/** Gives the headers that say how the body of a request is to be read, as the API gets them. */
function readBodyHeaders({ headers }: OutgoingCall): Headers {
  return new Headers(
    ['content-type', 'content-encoding'].flatMap((name) =>
      headers[name] === undefined ? [] : [[name, String(headers[name])]],
    ),
  );
}

/** Lets the server's client build the request, for its credentials and its default headers and query. */
async function buildOwnRequest(
  client: ApiClient,
  { httpMethod, path, headers }: { httpMethod: string; path: string; headers: IncomingHttpHeaders },
): Promise<{ url: string; headers: Headers }> {
  const security = headers[securityHeader];
  const requestOptions = {
    method: httpMethod.toLowerCase(),
    path,
    ...(typeof security === 'string' ? { __security: readSecurity(security) } : {}),
  } as Parameters<ApiClient['buildRequest']>[0];
  try {
    const { req, url } = await client.buildRequest(requestOptions);
    return { url, headers: new Headers(req.headers) };
  } catch {
    // The cause is not repeated, because its message may quote a value.
    throw new GateRefusal(
      401,
      'The server has no working credential for this call. Ask whoever runs the server to check its credentials.',
    );
  }
}

/** Reads the security requirement of a method. It only chooses between the credentials the server's client has. */
function readSecurity(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new GateRefusal(400, `The ${securityHeader} header is not valid. Leave it to the client.`);
  }
}

/** The two ends of a call at the gate. */
interface GateExchange {
  request: IncomingMessage;
  /** The body of the request, when it may hold fields and so was read already. */
  body: Buffer | undefined;
  response: ServerResponse;
  mask: SecretMask;
  /** Told why an answer was cut off. */
  problems: Set<string>;
}

/** Sends a call to the API and its answer back, both as they arrive but for a body with fields. */
function send(
  { path, headers }: OutgoingCall,
  target: GateTarget,
  { request, body, response, mask, problems }: GateExchange,
): ClientRequest {
  const { baseUrl, httpMethod } = target;
  const start = baseUrl.protocol === 'https:' ? sendHttps : sendHttp;
  const call = start(new URL(baseUrl.origin), { method: httpMethod, path, headers });
  call.once('error', (error: NodeJS.ErrnoException) => {
    refuse(
      response,
      new GateRefusal(
        502,
        `The API at ${baseUrl.host} did not answer (${error.code ?? 'connection lost'}). Try again later, or ask whoever runs the server to check its connection.`,
      ),
    );
  });
  call.once('response', (answer) => {
    const encoding = answer.headers['content-encoding'] ?? '';
    const decoders = createDecoders(encoding, (reason) => problems.add(reason));
    try {
      if (decoders === undefined) {
        throw new GateRefusal(
          502,
          `The API answered with data compressed in a way that this server cannot read (${encoding}). This result cannot be read here; tell the user so.`,
        );
      }
      response.writeHead(answer.statusCode ?? 502, buildAnswerHeaders(answer, target, mask));
    } catch (error) {
      answer.destroy();
      refuse(response, toRefusal(error, mask));
      return;
    }
    // At once, so that the code can start on a stream before its first event.
    response.flushHeaders();
    pipeline([answer, ...decoders, mask.createStream(), response], () => undefined);
  });
  response.once('close', () => {
    call.destroy();
  });
  if (body !== undefined) {
    call.end(body);
  } else if (
    request.headers['content-length'] === undefined &&
    request.headers['transfer-encoding'] === undefined
  ) {
    call.end();
  } else {
    // An error of either side is reported by the listener above.
    pipeline(request, call, () => undefined);
  }
  return call;
}

/**
 * Chooses the headers of an answer the code gets. A redirect that stays with the API leads back through the gate, which
 * then judges it as any other call.
 *
 * @throws GateRefusal for a redirect to another host.
 */
function buildAnswerHeaders(
  answer: IncomingMessage,
  target: GateTarget,
  mask: SecretMask,
): OutgoingHttpHeaders {
  const headers: OutgoingHttpHeaders = {};
  // Of an answer that is decoded, the length is another one.
  const isDecoded = answer.headers['content-encoding'] !== undefined;
  for (const [name, value] of Object.entries(answer.headers)) {
    const isOfEncoding = isDecoded && /^content-(?:encoding|length)$/.test(name);
    if (value !== undefined && !isOfEncoding && !refusedAnswerHeaders.has(name)) {
      headers[name] = mask.maskText(String(value));
    }
  }
  const { location } = answer.headers;
  if (location !== undefined && redirectStatuses.has(answer.statusCode ?? 0)) {
    headers['location'] = mask.maskText(toGateLocation(location, target));
  }
  return headers;
}

function toGateLocation(location: string, { baseUrl, basePath, path, gateUrl }: GateTarget): string {
  const from = new URL(`${baseUrl.origin}${basePath}${path}`);
  const to = URL.canParse(location, from.href) ? new URL(location, from.href) : undefined;
  if (to?.origin !== baseUrl.origin || !to.pathname.startsWith(`${basePath}/`)) {
    throw new GateRefusal(
      502,
      `The API answered with a redirect to ${to?.host ?? 'an address that is not valid'}, and code may call only ${baseUrl.host}${basePath}. This result cannot be read here; tell the user so.`,
    );
  }
  return `${gateUrl}${to.pathname.slice(basePath.length)}${to.search}`;
}

function toRefusal(error: unknown, mask: SecretMask): GateRefusal {
  if (error instanceof GateRefusal) {
    return new GateRefusal(error.status, mask.maskText(error.message));
  }
  if (error instanceof BodyRefusal) {
    return new GateRefusal(403, error.message);
  }
  return new GateRefusal(500, 'The MCP server could not send this call. Try again.');
}

/** Answers a call that was not sent on, in the shape of an API error, which the client does not retry. */
function refuse(response: ServerResponse, { status, message }: GateRefusal): void {
  if (response.headersSent) {
    response.destroy();
    return;
  }
  // What is left of the request is read and dropped, or the sender may lose the answer with the connection.
  response.req.resume();
  response.writeHead(status, {
    'content-type': 'application/json',
    'x-should-retry': 'false',
    connection: 'close',
  });
  response.end(JSON.stringify({ message, error: { message } }));
}

/** Creates a test for names. An underscore counts as a hyphen, as many servers read both as the same. */
function matchNames(names: readonly string[]): (name: string) => boolean {
  const known = new Set(names.map((name) => name.toLowerCase().replaceAll('_', '-')));
  return (name) => known.has(name.toLowerCase().replaceAll('_', '-'));
}

function isSameText(given: string, expected: string): boolean {
  const [givenBytes, expectedBytes] = [Buffer.from(given), Buffer.from(expected)];
  return givenBytes.length === expectedBytes.length && timingSafeEqual(givenBytes, expectedBytes);
}
