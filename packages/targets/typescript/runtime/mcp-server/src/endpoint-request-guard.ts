import { endpointLimits } from './endpoint-limits.js';
import type { CallPolicy } from './methods-resolver.js';
import { methodFieldPattern, overridingHeaderPattern, redirectStatuses } from './request-rules.js';
import { readPath } from './request-templates.js';
import type { SecretMask } from './secret-mask.js';

/** The part of the API client that sends requests. Every attempt of every request goes through it. */
export interface SendingClient {
  baseURL: string;
  /** The header by which the API knows a request it already got, if it has one. */
  idempotencyHeader?: string | undefined;
  fetchWithTimeout: (
    url: string,
    init: RequestInit | undefined,
    milliseconds: number,
    controller: AbortController,
  ) => Promise<Response>;
}

/** What the guard of a client needs. */
export interface GuardOptions {
  /** Which requests may be sent. */
  policy: CallPolicy;
  /** Told every credential that is sent. */
  mask: SecretMask;
  /** The headers that carry a credential, besides `Authorization` and `Cookie`. */
  credentialHeaders: readonly string[];
  /** The query parameters that carry a credential. */
  credentialQueryNames: readonly string[];
}

/** Why a call has no result, in the server's own words. */
export class CallProblem extends Error {}

/** Why a request is not sent. */
class RequestRefusal extends CallProblem {}

/** What is known of the requests of a guarded client. */
export interface RequestGuard {
  /** Gives the real cause of an error of the client, when the guard answered a request in place of the API. */
  findCause: (error: unknown) => Error | undefined;
  /** Whether the API may have got a request of the call that has this signal. */
  isSent: (signal: AbortSignal) => boolean;
}

/** What the client builds a request from. */
interface RequestSource {
  method: string;
  path: string;
  body?: unknown;
}

/** The client's own hook, which it does not declare as public. It runs on each request, just before that is sent. */
interface PreparingClient {
  prepareRequest: (request: RequestInit, context: { url: string; options: RequestSource }) => Promise<void>;
}

/** The HTTP methods that do no more when a request is sent twice. */
const repeatableMethods = new Set(['GET', 'HEAD', 'PUT', 'DELETE']);

/** The codes of a connection that was never made, so that nothing was sent. */
const unconnectedCodes = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT']);

/** What a call is told when the policy refuses its request. */
const permissionRefusal =
  'The permissions of this server do not allow the request that this call makes. Use other arguments, or ask whoever runs the server to change --code-allowed-methods, --code-blocked-methods or --code-allow-http-gets, or code_exec_permissions where it was generated.';

/** What a call is told when its path is refused under any permissions. */
const pathRefusal =
  'The path of this request holds something that servers read in different ways, such as `..`, a backslash, or a percent sign before two digits, so it is never sent. No permission changes that. Check the values of the arguments that belong to the path.';

/**
 * Has the policy judge every request the client sends, just as it is sent, retries and redirects included. The client
 * then reaches the API under its base URL and nothing else, but for the token requests it makes for itself.
 *
 * A request that is refused is answered here with an error that the client does not retry. So is one that may have been
 * carried out without an answer, when sending it again could do it twice.
 */
export function guardClient(client: SendingClient, options: GuardOptions): RequestGuard {
  const causes = new WeakMap<object, Error>();
  const sentSignals = new WeakSet<AbortSignal>();
  const tokenRequests = new WeakSet<object>();
  const misplacedRequests = new WeakMap<object, RequestRefusal>();
  const preparing = client as unknown as PreparingClient;
  const prepare = preparing.prepareRequest.bind(client);
  preparing.prepareRequest = async (request, context): Promise<void> => {
    await prepare(request, context);
    if (isTokenRequest(context.options)) {
      tokenRequests.add(request);
    } else if (!options.policy.mayRun(context.options.method, context.options.path)) {
      // The address no longer shows a `..` in an argument, which would make the request another method's.
      misplacedRequests.set(request, toPolicyRefusal(context.options.path));
    }
  };
  const send = client.fetchWithTimeout.bind(client);
  client.fetchWithTimeout = async (url, init, milliseconds, controller): Promise<Response> => {
    const request = init ?? {};
    if (tokenRequests.has(request)) {
      addSecrets(new Headers(request.headers), options);
      return send(url, init, milliseconds, controller);
    }
    let isSent = false;
    const markSent = (): void => {
      isSent = true;
      if (request.signal) {
        sentSignals.add(request.signal);
      }
    };
    try {
      const misplaced = misplacedRequests.get(request);
      if (misplaced !== undefined) {
        throw misplaced;
      }
      const answer = await sendJudged(new URL(url), request, {
        judge: (address, judged) => {
          judge(address, judged, client.baseURL, options);
        },
        send: async (address, judged) => {
          try {
            const received = await send(address, judged, milliseconds, controller);
            markSent();
            return received;
          } catch (error) {
            if (!isNeverConnected(error)) {
              markSent();
            }
            throw error;
          }
        },
      });
      return limitAnswer(answer);
    } catch (error) {
      const isLost = isSent && request.signal?.aborted !== true && !isRepeatable(request, client);
      if (!(error instanceof RequestRefusal) && !isLost) {
        throw error;
      }
      const cause =
        error instanceof RequestRefusal ? error : (
          new Error(controller.signal.aborted ? 'Request timed out.' : 'Connection error.')
        );
      const answer = Response.json(
        { message: cause.message },
        { status: cause === error ? 403 : 504, headers: { 'x-should-retry': 'false' } },
      );
      causes.set(answer.headers, cause);
      return answer;
    }
  };
  return {
    findCause: (error): Error | undefined => {
      const headers =
        typeof error === 'object' && error !== null && 'headers' in error ? error.headers : null;
      return typeof headers === 'object' && headers !== null ? causes.get(headers) : undefined;
    },
    isSent: (signal) => sentSignals.has(signal),
  };
}

/** Whether a request may be sent again when nobody knows if the API carried it out. */
function isRepeatable(
  { method = 'get', headers }: RequestInit,
  { idempotencyHeader }: SendingClient,
): boolean {
  return (
    repeatableMethods.has(method.toUpperCase()) ||
    (idempotencyHeader !== undefined && new Headers(headers).has(idempotencyHeader))
  );
}

/** Whether `fetch` failed before there was a connection to send anything on. */
function isNeverConnected(error: unknown): boolean {
  const { code } = Object(error instanceof Error ? error.cause : undefined) as { code?: unknown };
  return typeof code === 'string' && unconnectedCodes.has(code);
}

/**
 * Whether the client asks for a token of its own. No input of a tool can make it so: the path of a method starts with a
 * slash, and only the client's own code builds a body of this kind.
 */
function isTokenRequest({ method, path, body }: RequestSource): boolean {
  return (
    method === 'post' &&
    /^https?:\/\//i.test(path) &&
    body instanceof URLSearchParams &&
    body.get('grant_type') === 'client_credentials'
  );
}

/** How a request is judged and sent. */
interface Sender {
  /** Throws when the request may not be sent. */
  judge: (address: URL, request: RequestInit) => void;
  send: (address: string, request: RequestInit) => Promise<Response>;
}

/** Sends a request and follows the redirects that answer it, each judged before it is sent. */
async function sendJudged(firstAddress: URL, firstRequest: RequestInit, sender: Sender): Promise<Response> {
  let address = firstAddress;
  let request = firstRequest;
  for (let redirects = 0; ; redirects += 1) {
    sender.judge(address, request);
    const answer = await sender.send(address.href, { ...request, redirect: 'manual' });
    const location = answer.headers.get('location');
    if (location === null || !redirectStatuses.has(answer.status)) {
      return answer;
    }
    await answer.body?.cancel().catch(() => undefined);
    if (redirects === endpointLimits.redirects || !URL.canParse(location, address.href)) {
      throw new RequestRefusal('The API answered with redirects that lead nowhere.');
    }
    address = new URL(location, address.href);
    request = toRedirected(request, answer.status);
  }
}

/** Says why the policy refused a path: for what it holds, or for the permissions. */
function toPolicyRefusal(path: string): RequestRefusal {
  return new RequestRefusal(readPath(path) === undefined ? pathRefusal : permissionRefusal);
}

/** Refuses a request that the policy does not allow, or that a server could take for another one. */
function judge(address: URL, request: RequestInit, baseUrl: string, options: GuardOptions): void {
  const base = new URL(baseUrl);
  const basePath = base.pathname.replace(/\/+$/, '');
  if (address.origin !== base.origin || !address.pathname.startsWith(`${basePath}/`)) {
    throw new RequestRefusal(
      `This server calls only ${base.host}${basePath}, and this call leads to another address, perhaps by a redirect of the API. Its result cannot be read here; tell the user so.`,
    );
  }
  const httpMethod = (request.method ?? 'get').toUpperCase();
  const path = address.pathname.slice(basePath.length);
  if (!options.policy.mayRun(httpMethod, path)) {
    throw toPolicyRefusal(path);
  }
  const headers = new Headers(request.headers);
  const fields = [...address.searchParams.keys(), ...listFormFields(request.body, headers)];
  const headerNames = [...headers.keys()].map((name) => name.replaceAll('_', '-'));
  if (
    fields.some((name) => methodFieldPattern.test(name)) ||
    headerNames.some((name) => overridingHeaderPattern.test(name))
  ) {
    throw new RequestRefusal('A call cannot choose another HTTP method, host or path in its arguments.');
  }
  addSecrets(headers, options);
  for (const name of options.credentialQueryNames) {
    address.searchParams.getAll(name).forEach((value) => {
      options.mask.add(value);
    });
  }
}

/** Hides from now on the credentials that a request carries in its headers. */
function addSecrets(headers: Headers, { mask, credentialHeaders }: GuardOptions): void {
  for (const name of ['authorization', 'cookie', ...credentialHeaders]) {
    const value = headers.get(name);
    if (value !== null) {
      mask.add(value);
      mask.add(value.replace(/^\S+ +/, ''));
    }
  }
}

/** Lists the names in a body that is a form. */
function listFormFields(body: unknown, headers: Headers): string[] {
  if (body instanceof FormData || body instanceof URLSearchParams) {
    return [...body.keys()];
  }
  const isForm = headers.get('content-type')?.includes('application/x-www-form-urlencoded') === true;
  return isForm && typeof body === 'string' ? [...new URLSearchParams(body).keys()] : [];
}

/** Gives the request that follows a redirect, as a browser makes it. */
function toRedirected(request: RequestInit, status: number): RequestInit {
  const httpMethod = (request.method ?? 'get').toUpperCase();
  const isReadNext =
    (status === 303 && httpMethod !== 'GET' && httpMethod !== 'HEAD') ||
    ((status === 301 || status === 302) && httpMethod === 'POST');
  if (!isReadNext) {
    if (request.body instanceof ReadableStream) {
      throw new RequestRefusal('The API answered with a redirect, and what was sent cannot be sent again.');
    }
    return request;
  }
  const headers = new Headers(request.headers);
  for (const name of ['content-type', 'content-length', 'content-encoding']) {
    headers.delete(name);
  }
  return { ...request, method: 'GET', headers, body: null };
}

/** Ends an answer with an error once it is longer than one call may read. */
function limitAnswer(answer: Response): Response {
  if (answer.body === null) {
    return answer;
  }
  let length = 0;
  const limited = answer.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform: (chunk, controller): void => {
        length += chunk.length;
        if (length > endpointLimits.answerBytes) {
          controller.error(
            new CallProblem(
              `The answer of the API is larger than ${endpointLimits.answerBytes / 1024 / 1024} MB. Ask for less, for example with a limit or a filter.`,
            ),
          );
        } else {
          controller.enqueue(chunk);
        }
      },
    }),
  );
  const { status, statusText, headers } = answer;
  return new Response(limited, { status, statusText, headers });
}
