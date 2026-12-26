import { endpointLimits } from './endpoint-limits.js';
import type { CallPolicy } from './methods-resolver.js';
import type { SecretMask } from './secret-mask.js';

/** The part of the API client that sends requests. Every attempt of every request goes through it. */
export interface SendingClient {
  baseURL: string;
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

/** Says that an answer is more than one call may read. */
export class AnswerLimitError extends Error {}

/** Why a request is not sent. */
class RequestRefusal extends Error {}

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

const redirectStatuses = new Set([301, 302, 303, 307, 308]);

/** What a call is told when the policy refuses its request. */
const permissionRefusal =
  'The permissions of this server do not allow the request that this call makes. Use other arguments, or ask whoever runs the server to change --code-allowed-methods, --code-blocked-methods or --code-allow-http-gets.';

/** Names in a query or a form by which some servers take another HTTP method than the one that is sent. */
const methodFieldPattern = /^_(?:http_?)?method$/i;

/** Headers by which some servers take another method, path or host than the ones that are sent. */
const overridingHeaderPattern =
  /^(?:host|(?:x-)?http-method(?:-override)?|x-method(?:-override)?|x-original-(?:url|uri|method|host|path)|x-rewrite-.*|x-forwarded-(?:uri|url|path|prefix|method|host))$/;

/**
 * Has the policy judge every request the client sends, just as it is sent, retries and redirects included. The client
 * then reaches the API under its base URL and nothing else, but for the token requests it makes for itself.
 *
 * A request that is refused is answered here with a 403, which the client does not retry.
 *
 * @returns a function that gives the reason when an error of the client comes from such a refusal.
 */
export function guardClient(
  client: SendingClient,
  options: GuardOptions,
): (error: unknown) => string | undefined {
  const refusals = new WeakMap<object, string>();
  const tokenRequests = new WeakSet<object>();
  const misplacedRequests = new WeakSet<object>();
  const preparing = client as unknown as PreparingClient;
  const prepare = preparing.prepareRequest.bind(client);
  preparing.prepareRequest = async (request, context): Promise<void> => {
    await prepare(request, context);
    if (isTokenRequest(context.options)) {
      tokenRequests.add(request);
    } else if (!options.policy.mayRun(context.options.method, context.options.path)) {
      // The address no longer shows a `..` in an argument, which would make the request another method's.
      misplacedRequests.add(request);
    }
  };
  const send = client.fetchWithTimeout.bind(client);
  client.fetchWithTimeout = async (url, init, milliseconds, controller): Promise<Response> => {
    const request = init ?? {};
    if (tokenRequests.has(request)) {
      addSecrets(new Headers(request.headers), options);
      return send(url, init, milliseconds, controller);
    }
    try {
      if (misplacedRequests.has(request)) {
        throw new RequestRefusal(permissionRefusal);
      }
      const answer = await sendJudged(new URL(url), request, {
        judge: (address, judged) => {
          judge(address, judged, client.baseURL, options);
        },
        send: (address, judged) => send(address, judged, milliseconds, controller),
      });
      return limitAnswer(answer);
    } catch (error) {
      if (!(error instanceof RequestRefusal)) {
        throw error;
      }
      const answer = Response.json(
        { message: error.message },
        { status: 403, headers: { 'x-should-retry': 'false' } },
      );
      refusals.set(answer.headers, error.message);
      return answer;
    }
  };
  return (error) => {
    const headers = typeof error === 'object' && error !== null && 'headers' in error ? error.headers : null;
    return typeof headers === 'object' && headers !== null ? refusals.get(headers) : undefined;
  };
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
  if (!options.policy.mayRun(httpMethod, address.pathname.slice(basePath.length))) {
    throw new RequestRefusal(permissionRefusal);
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
            new AnswerLimitError(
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
