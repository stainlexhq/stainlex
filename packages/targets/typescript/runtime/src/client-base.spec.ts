import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BaseStainlexClient, type ClientOptions } from './client-base';
import type { Fetch } from './internal/builtin-types';
import {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIUserAbortError,
  BadRequestError,
  InternalServerError,
  StainlexError,
} from './core/error';
import { getPlatformHeaders } from './internal/detect-platform';
import { buildHeaders } from './internal/headers';
import type { FinalRequestOptions, RequestOptions } from './internal/request-options';
import type { Logger } from './internal/utils/log';

/** A client built from the template's stand-ins: one option, one environment. */
class StandInClient extends BaseStainlexClient {}

/** What a scripted fetch answers one attempt with: a status and headers, or a thrown error. */
type ScriptedAnswer = { status: number; headers?: Record<string, string>; body?: string } | Error;

/** A fetch that answers each attempt from a script and records when, and with what, it was called. */
type ScriptedServer = {
  fetch: Fetch;
  /** The fake-clock time of each attempt. */
  times: number[];
  /** Each attempt's request. */
  requests: Request[];
};

/** Builds a fetch that answers attempt n with `answers[n]`, then 200 `{}` once the script runs out. */
function scriptServer(...answers: ScriptedAnswer[]): ScriptedServer {
  const server: ScriptedServer = {
    times: [],
    requests: [],
    fetch: (url, init) => {
      const answer = answers[server.times.length] ?? { status: 200 };
      server.times.push(Date.now());
      server.requests.push(new Request(url, init));
      if (answer instanceof Error) {
        return Promise.reject(answer);
      }
      const body = answer.body ?? (answer.status === 200 ? '{}' : null);
      return Promise.resolve(
        new Response(body, {
          status: answer.status,
          headers: { 'content-type': 'application/json', ...answer.headers },
        }),
      );
    },
  };
  return server;
}

/** Builds a fetch that never answers: it rejects only when its attempt's signal aborts. */
function hangServer(): ScriptedServer {
  const server: ScriptedServer = {
    times: [],
    requests: [],
    fetch: (url, init) => {
      server.times.push(Date.now());
      server.requests.push(new Request(url, init));
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('This operation was aborted', 'AbortError'));
        });
      });
    },
  };
  return server;
}

/** Builds a client on the stand-in base URL with the fetch given, holding the bearer token `key`. */
function buildClient(fetch: Fetch, options: ClientOptions = {}): StandInClient {
  return new StandInClient({ bearerToken: 'key', baseURL: 'https://api.example.invalid', fetch, ...options });
}

/** The gaps between consecutive attempts, in fake-clock milliseconds. */
function gapsOf(times: readonly number[]): number[] {
  return times.slice(1).map((time, index) => time - (times[index] ?? time));
}

/** Runs a call to completion on the fake clock and returns its settled outcome. */
async function settle<T>(call: Promise<T>): Promise<PromiseSettledResult<T>> {
  const outcome = Promise.allSettled([call]);
  await vi.runAllTimersAsync();
  const [settled] = await outcome;
  return settled;
}

/** The reason a settled call was rejected with, failing the test when it was fulfilled. */
function requireRejection<T>(outcome: PromiseSettledResult<T>): unknown {
  if (outcome.status === 'fulfilled') {
    throw new Error('the call was fulfilled');
  }
  return outcome.reason;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  vi.spyOn(Math, 'random').mockReturnValue(0);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('BaseStainlexClient retries', () => {
  it('503, 503, 200 waits 500 then 1000 ms at random 0', async () => {
    const server = scriptServer({ status: 503 }, { status: 503 });

    const outcome = await settle(buildClient(server.fetch).get('/x'));

    expect(outcome).toEqual({ status: 'fulfilled', value: {} });
    expect(gapsOf(server.times)).toEqual([500, 1000]);
  });

  it('delays fall in [375, 500] and [750, 1000] at random 0.999', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.999);
    const server = scriptServer({ status: 503 }, { status: 503 });

    await settle(buildClient(server.fetch).get('/x'));

    const [first = 0, second = 0] = gapsOf(server.times);
    expect(first).toBeGreaterThanOrEqual(375);
    expect(first).toBeLessThan(500);
    expect(second).toBeGreaterThanOrEqual(750);
    expect(second).toBeLessThan(1000);
  });

  it('400 makes one attempt', async () => {
    const server = scriptServer({ status: 400 });

    const outcome = await settle(buildClient(server.fetch).get('/x'));

    expect(requireRejection(outcome)).toBeInstanceOf(BadRequestError);
    expect(server.times).toHaveLength(1);
  });

  it.each([408, 409, 429, 500])('%i is retried', async (status) => {
    const server = scriptServer({ status });

    await settle(buildClient(server.fetch).get('/x'));

    expect(server.times).toHaveLength(2);
  });

  it('x-should-retry true retries a 400, and false stops a 500', async () => {
    const server = scriptServer(
      { status: 400, headers: { 'x-should-retry': 'true' } },
      { status: 500, headers: { 'x-should-retry': 'false' } },
    );

    const outcome = await settle(buildClient(server.fetch).get('/x'));

    expect(requireRejection(outcome)).toBeInstanceOf(InternalServerError);
    expect(server.times).toHaveLength(2);
  });

  it('retry-after-ms 1500 waits 1500', async () => {
    const server = scriptServer({ status: 503, headers: { 'retry-after-ms': '1500' } });

    await settle(buildClient(server.fetch).get('/x'));

    expect(gapsOf(server.times)).toEqual([1500]);
  });

  it('maxRetries 6 waits 500, 1000, 2000, 4000, 8000, then 8000 ms at random 0: the backoff stops at its ceiling', async () => {
    const server = scriptServer(...Array.from({ length: 7 }, () => ({ status: 503 })));

    await settle(buildClient(server.fetch, { maxRetries: 6 }).get('/x'));

    expect(gapsOf(server.times)).toEqual([500, 1000, 2000, 4000, 8000, 8000]);
  });

  it('retry-after 2 waits 2000', async () => {
    const server = scriptServer({ status: 503, headers: { 'retry-after': '2' } });

    await settle(buildClient(server.fetch).get('/x'));

    expect(gapsOf(server.times)).toEqual([2000]);
  });

  it('retry-after 120 uses backoff', async () => {
    const server = scriptServer({ status: 503, headers: { 'retry-after': '120' } });

    await settle(buildClient(server.fetch).get('/x'));

    expect(gapsOf(server.times)).toEqual([500]);
  });

  it('retry-after-ms 0 retries at once', async () => {
    const server = scriptServer({ status: 503, headers: { 'retry-after-ms': '0' } });

    await settle(buildClient(server.fetch).get('/x'));

    expect(gapsOf(server.times)).toEqual([0]);
  });

  it('an HTTP-date retry-after is honoured', async () => {
    const retryAt = new Date(Date.now() + 3000).toUTCString();
    const server = scriptServer({ status: 503, headers: { 'retry-after': retryAt } });

    await settle(buildClient(server.fetch).get('/x'));

    expect(gapsOf(server.times)).toEqual([3000]);
  });

  it('a hung server raises APIConnectionTimeoutError after maxRetries + 1 attempts', async () => {
    const server = hangServer();

    const outcome = await settle(buildClient(server.fetch, { timeout: 5 }).get('/x'));

    expect(requireRejection(outcome)).toBeInstanceOf(APIConnectionTimeoutError);
    expect(server.times).toHaveLength(3);
    expect(gapsOf(server.times)).toEqual([505, 1005]);
  });

  it('an abort is APIUserAbortError and not retried', async () => {
    const server = hangServer();
    const caller = new AbortController();

    const call = buildClient(server.fetch).get('/x', { signal: caller.signal });
    setTimeout(() => {
      caller.abort();
    }, 10);
    const outcome = await settle(call);

    expect(requireRejection(outcome)).toBeInstanceOf(APIUserAbortError);
    expect(server.times).toHaveLength(1);
  });

  it("lets go of the caller's signal after each failed attempt, so retries leave no listener behind", async () => {
    const failure = new TypeError('fetch failed');
    const server = scriptServer(failure, failure, failure);
    const caller = new AbortController();
    const added = vi.spyOn(caller.signal, 'addEventListener');
    const removed = vi.spyOn(caller.signal, 'removeEventListener');

    await settle(buildClient(server.fetch).get('/x', { signal: caller.signal }));

    expect(added).toHaveBeenCalledTimes(3);
    expect(removed.mock.calls.map(([type, listener]) => [type, listener])).toEqual(
      added.mock.calls.map(([type, listener]) => [type, listener]),
    );
  });

  it('a fetch TypeError is APIConnectionError with its cause', async () => {
    const failure = new TypeError('fetch failed');
    const server = scriptServer(failure, failure, failure);

    const outcome = await settle(buildClient(server.fetch).get('/x'));

    const reason = requireRejection(outcome);
    expect(reason).toBeInstanceOf(APIConnectionError);
    expect(reason).not.toBeInstanceOf(APIConnectionTimeoutError);
    expect(reason).toHaveProperty('cause', failure);
    expect(server.times).toHaveLength(3);
  });

  it('per-request maxRetries and timeout win', async () => {
    const server = hangServer();

    const outcome = await settle(
      buildClient(server.fetch, { maxRetries: 5, timeout: 60000 }).get('/x', { maxRetries: 1, timeout: 20 }),
    );

    expect(requireRejection(outcome)).toBeInstanceOf(APIConnectionTimeoutError);
    expect(gapsOf(server.times)).toEqual([520]);
  });

  it('gives a status error the "<status> <message>" message from its JSON body', async () => {
    const server = scriptServer({ status: 404, body: '{"message":"no such card"}' });

    const outcome = await settle(buildClient(server.fetch).get('/x'));

    expect(requireRejection(outcome)).toHaveProperty('message', '404 no such card');
  });
});

describe('BaseStainlexClient requests', () => {
  it('sends Accept, then auth, then the JSON body, and resolves to the parsed response', async () => {
    const server = scriptServer({ status: 200, body: '{"id":"acc_1"}' });

    const outcome = await settle(
      buildClient(server.fetch).post('/accounts', { body: { name: 'Jane' }, query: { tags: ['a', 'b'] } }),
    );

    expect(outcome).toEqual({ status: 'fulfilled', value: { id: 'acc_1' } });
    const [sent] = server.requests;
    expect(sent?.method).toBe('POST');
    expect(sent?.url).toBe('https://api.example.invalid/accounts?tags=a%2Cb');
    expect(sent?.headers.get('accept')).toBe('application/json');
    expect(sent?.headers.get('authorization')).toBe('Bearer key');
    expect(sent?.headers.get('content-type')).toBe('application/json');
    expect(await sent?.text()).toBe('{"name":"Jane"}');
  });

  it('lets a per-request header replace Accept, and a per-request null remove the auth header', async () => {
    const server = scriptServer();

    await settle(
      buildClient(server.fetch).get('/x', {
        headers: buildHeaders([{ Accept: 'text/plain', Authorization: null }]),
      }),
    );

    const [sent] = server.requests;
    expect(sent?.headers.get('accept')).toBe('text/plain');
    expect(sent?.headers.has('authorization')).toBe(false);
  });

  it('passes a URLSearchParams body through unchanged', async () => {
    const server = scriptServer();

    await settle(buildClient(server.fetch).post('/x', { body: new URLSearchParams({ a: '1' }) }));

    const [sent] = server.requests;
    expect(await sent?.text()).toBe('a=1');
    expect(sent?.headers.get('content-type')).toBe('application/x-www-form-urlencoded;charset=UTF-8');
  });

  it('keeps the query a path already carries, under the call query', async () => {
    const server = scriptServer();

    await settle(buildClient(server.fetch).get('/items?cursor=c1&limit=5', { query: { limit: 10 } }));

    expect(server.requests[0]?.url).toBe('https://api.example.invalid/items?cursor=c1&limit=10');
  });

  it('a per-request path replaces the method path, as the reference SDK spreads the call options last', async () => {
    const server = scriptServer();

    await settle(buildClient(server.fetch).get('/items', { path: '/_stainless_unknown_path' }));

    expect(server.requests[0]?.url).toBe('https://api.example.invalid/_stainless_unknown_path');
  });

  it('raises APIUserAbortError when the caller aborts while the body is read', async () => {
    const caller = new AbortController();
    const respondWithEndlessBody: Fetch = (_url, init) =>
      Promise.resolve(
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller): void {
              controller.enqueue(new TextEncoder().encode('{"id":'));
              init?.signal?.addEventListener('abort', () => {
                controller.error(new DOMException('This operation was aborted', 'AbortError'));
              });
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      );

    const call = buildClient(respondWithEndlessBody).get('/x', { signal: caller.signal });
    setTimeout(() => {
      caller.abort();
    }, 5);
    const outcome = await settle(call);

    expect(requireRejection(outcome)).toBeInstanceOf(APIUserAbortError);
  });
});

/** An async iterable of the chunks given, readable once, like a Node read stream. */
function oneShotBytes(...chunks: string[]): AsyncIterable<Uint8Array> {
  let isRead = false;
  return {
    async *[Symbol.asyncIterator](): AsyncGenerator<Uint8Array> {
      if (isRead) {
        return;
      }
      isRead = true;
      for (const chunk of chunks) {
        await Promise.resolve();
        yield new TextEncoder().encode(chunk);
      }
    },
  };
}

describe('BaseStainlexClient raw bodies (F15, AN-M2b 8)', () => {
  it.each([
    ['a FormData', (): RequestInit['body'] => new FormData(), 'multipart/form-data'],
    ['a Blob', (): RequestInit['body'] => new Blob(['raw']), null],
    ['an ArrayBuffer', (): RequestInit['body'] => new TextEncoder().encode('raw').buffer, null],
    ['a typed array', (): RequestInit['body'] => new TextEncoder().encode('raw'), null],
    ['a DataView', (): RequestInit['body'] => new DataView(new TextEncoder().encode('raw').buffer), null],
  ])('sends %s body as it is, with no JSON Content-Type', async (_kind, makeBody, contentTypePrefix) => {
    const server = scriptServer();

    await settle(buildClient(server.fetch).post('/x', { body: makeBody() }));

    const contentType = server.requests[0]?.headers.get('content-type') ?? null;
    expect(contentType === null ? null : contentType.split(';')[0]).toBe(contentTypePrefix);
  });

  it('sends a ReadableStream body as it is, half duplex', async () => {
    const server = scriptServer();
    const body = new ReadableStream<Uint8Array>({
      start(controller): void {
        controller.enqueue(new TextEncoder().encode('streamed'));
        controller.close();
      },
    });

    const outcome = await settle(buildClient(server.fetch).post('/x', { body }));

    expect(outcome.status).toBe('fulfilled');
    expect(await server.requests[0]?.text()).toBe('streamed');
  });

  it('hypeman-ts-22f83f9d H1: builds an iterator or async-iterable body as a ReadableStream, with no Content-Type', async () => {
    const chunks = (): Uint8Array[] => [new TextEncoder().encode('a\n'), new TextEncoder().encode('b\n')];
    const generate = async function* (): AsyncGenerator<Uint8Array> {
      await Promise.resolve();
      yield* chunks();
    };
    const client = buildClient(scriptServer().fetch);

    for (const body of [chunks()[Symbol.iterator](), generate()]) {
      const { req } = await client.buildRequest({ method: 'post', path: '/x', body });

      expect(new Headers(req.headers).get('content-type')).toBeNull();
      expect(req.body).toBeInstanceOf(ReadableStream);
      expect(await new Response(req.body ?? null).text()).toBe('a\nb\n');
    }
  });

  it('sends a string body as it is when the call sets a Content-Type, else as JSON', async () => {
    const server = scriptServer();
    const textClient = buildClient(server.fetch);

    await settle(textClient.post('/x', { body: 'a,b', headers: { 'Content-Type': 'text/csv' } }));
    await settle(textClient.post('/x', { body: 'a,b' }));

    const [text, json] = server.requests;
    expect([text?.headers.get('content-type'), await text?.text()]).toEqual(['text/csv', 'a,b']);
    expect([json?.headers.get('content-type'), await json?.text()]).toEqual(['application/json', '"a,b"']);
  });

  it('an async-iterable binary body retried after 503 sends equal bytes twice, with its Content-Type (MB-3)', async () => {
    const server = scriptServer({ status: 503 });

    const outcome = await settle(
      buildClient(server.fetch).post('/upload', {
        body: oneShotBytes('one ', 'shot'),
        headers: { 'Content-Type': 'application/octet-stream' },
      }),
    );

    expect(outcome.status).toBe('fulfilled');
    expect(server.requests).toHaveLength(2);
    const sent = await Promise.all(server.requests.map((request) => request.text()));
    expect(sent).toEqual(['one shot', 'one shot']);
    expect(server.requests.map((request) => request.headers.get('content-type'))).toEqual([
      'application/octet-stream',
      'application/octet-stream',
    ]);
  });

  it("the method's Content-Type wins over the type a buffered body carries (MB-3)", async () => {
    const server = scriptServer();
    const body = new Response('%PDF', { headers: { 'content-type': 'text/plain' } });

    await settle(
      buildClient(server.fetch).post('/upload', { body, headers: { 'Content-Type': 'application/pdf' } }),
    );

    expect(server.requests[0]?.headers.get('content-type')).toBe('application/pdf');
  });

  it('a call with __binaryResponse resolves to the unread Response through APIPromise', async () => {
    const server = scriptServer({
      status: 200,
      body: '%PDF',
      headers: { 'content-type': 'application/pdf' },
    });

    const outcome = await settle(
      buildClient(server.fetch).get<Response>('/download', { __binaryResponse: true }),
    );

    if (outcome.status === 'rejected') {
      throw new Error('the call was rejected');
    }
    expect(outcome.value).toBeInstanceOf(Response);
    expect(outcome.value.bodyUsed).toBe(false);
    expect(await outcome.value.text()).toBe('%PDF');
  });

  it('a Response binary body is buffered once and replayed', async () => {
    const server = scriptServer({ status: 503 });

    await settle(buildClient(server.fetch).post('/upload', { body: new Response('bytes') }));

    const sent = await Promise.all(server.requests.map((request) => request.text()));
    expect(sent).toEqual(['bytes', 'bytes']);
  });
});

/**
 * A stand-in client whose `ApiKeyAuth` key goes in the query as `api_key`, as the writer fills
 * `authQuery` for a query API key. The stand-in's own schemes both send headers.
 */
class QueryKeyClient extends BaseStainlexClient {
  protected override authQuery(_opts: FinalRequestOptions): Promise<Record<string, string> | undefined> {
    return Promise.resolve(this.apiKey === null ? undefined : { api_key: this.apiKey });
  }
}

/**
 * A stand-in client whose `authQuery` selects no key, as a generated `authQuery` returns `{}` when
 * its key is `null` or its scheme is not picked.
 */
class EmptyQueryKeyClient extends BaseStainlexClient {
  protected override authQuery(_opts: FinalRequestOptions): Promise<Record<string, string> | undefined> {
    return Promise.resolve({});
  }
}

/** Sends one `GET /x` with the options given and returns the request `fetch` received. */
async function sendOne(
  client: BaseStainlexClient,
  server: ScriptedServer,
  options: RequestOptions = {},
): Promise<Request> {
  const outcome = await settle(client.get('/x', options));
  expect(outcome.status).toBe('fulfilled');
  const [sent] = server.requests;
  if (sent === undefined) {
    throw new Error('nothing was sent');
  }
  return sent;
}

/** The credential headers a request carried, by lowercase name. */
function credentialsOf(sent: Request): Record<string, string | null> {
  return { authorization: sent.headers.get('authorization'), 'x-api-key': sent.headers.get('x-api-key') };
}

describe('per-endpoint security', () => {
  it('__security {bearerAuth: true} with apiKey and bearerToken set sends Authorization only', async () => {
    const server = scriptServer();
    const client = buildClient(server.fetch, { apiKey: 'k', bearerToken: 't' });

    const sent = await sendOne(client, server, { __security: { bearerAuth: true } });

    expect(credentialsOf(sent)).toEqual({ authorization: 'Bearer t', 'x-api-key': null });
  });

  it('[{apiKeyAuth: true}, {bearerAuth: true}] with only bearerToken set sends Authorization: Bearer t', async () => {
    const server = scriptServer();
    const client = buildClient(server.fetch, { apiKey: null, bearerToken: 't' });

    const sent = await sendOne(client, server, { __security: [{ apiKeyAuth: true }, { bearerAuth: true }] });

    expect(credentialsOf(sent)).toEqual({ authorization: 'Bearer t', 'x-api-key': null });
  });

  it('[{}, {apiKeyAuth: true}] with no key sends no auth header', async () => {
    const server = scriptServer();
    const client = buildClient(server.fetch, { apiKey: null, bearerToken: null });

    const sent = await sendOne(client, server, { __security: [{}, { apiKeyAuth: true }] });

    expect(credentialsOf(sent)).toEqual({ authorization: null, 'x-api-key': null });
  });

  it('[{}, {apiKeyAuth: true}] with a key set sends no X-Api-Key (first satisfiable, UNCONFIRMED)', async () => {
    const server = scriptServer();
    const client = buildClient(server.fetch, { apiKey: 'k', bearerToken: null });

    const sent = await sendOne(client, server, { __security: [{}, { apiKeyAuth: true }] });

    expect(credentialsOf(sent)).toEqual({ authorization: null, 'x-api-key': null });
  });

  it('an unsatisfiable requirement rejects with StainlexError "No credentials for this request: set bearerToken." and fetch is never called', async () => {
    const server = scriptServer();
    const client = buildClient(server.fetch, { apiKey: 'k', bearerToken: null });

    const outcome = await settle(client.get('/x', { __security: { bearerAuth: true } }));

    const reason = requireRejection(outcome);
    expect(reason).toBeInstanceOf(StainlexError);
    expect(reason).toHaveProperty('message', 'No credentials for this request: set bearerToken.');
    expect(server.times).toEqual([]);
  });

  it('the error joins the options of an alternative with "and", and the alternatives with ", or"', async () => {
    const server = scriptServer();
    const client = buildClient(server.fetch, { apiKey: null, bearerToken: null });

    const outcome = await settle(
      client.get('/x', { __security: [{ apiKeyAuth: true, bearerAuth: true }, { bearerAuth: true }] }),
    );

    expect(requireRejection(outcome)).toHaveProperty(
      'message',
      'No credentials for this request: set apiKey and bearerToken, or bearerToken.',
    );
    expect(server.times).toEqual([]);
  });

  it('a scheme the client does not have is never satisfied, and never sends nothing in its place', async () => {
    const server = scriptServer();
    const client = buildClient(server.fetch, { apiKey: 'k', bearerToken: 't' });

    const outcome = await settle(client.get('/x', { __security: [{ undefinedScheme: true }] }));

    expect(requireRejection(outcome)).toBeInstanceOf(StainlexError);
    expect(server.times).toEqual([]);
  });

  it('a scheme named like an Object.prototype member is never satisfied, and rejects with StainlexError', async () => {
    const server = scriptServer();
    const client = buildClient(server.fetch, { apiKey: 'k', bearerToken: 't' });

    // Built from entries: an object literal's `constructor` key would be typed as Object's own.
    const prototypeNamed = ['constructor', 'toString'].map((key) => Object.fromEntries<true>([[key, true]]));

    const outcome = await settle(client.get('/x', { __security: prototypeNamed }));

    const reason = requireRejection(outcome);
    expect(reason).toBeInstanceOf(StainlexError);
    expect(server.times).toEqual([]);
  });

  it("a query key sends ?api_key=k; the call's own api_key wins", async () => {
    const keyServer = scriptServer();
    const ownServer = scriptServer();
    const options = { apiKey: 'k', baseURL: 'https://api.example.invalid' };

    const keySent = await sendOne(new QueryKeyClient({ ...options, fetch: keyServer.fetch }), keyServer);
    const ownSent = await sendOne(new QueryKeyClient({ ...options, fetch: ownServer.fetch }), ownServer, {
      query: { api_key: 'own' },
    });

    expect(keySent.url).toBe('https://api.example.invalid/x?api_key=k');
    expect(ownSent.url).toBe('https://api.example.invalid/x?api_key=own');
  });

  it('an authQuery that selects no key, as a generated one returns {}, leaves the URL without a query', async () => {
    const server = scriptServer();
    const client = new EmptyQueryKeyClient({ baseURL: 'https://api.example.invalid', fetch: server.fetch });

    const sent = await sendOne(client, server);

    expect(sent.url).toBe('https://api.example.invalid/x');
  });

  it("a query key replaces the path's own and gives way to the default query (UNCONFIRMED)", async () => {
    const pathServer = scriptServer();
    const defaultServer = scriptServer();
    const options = { apiKey: 'k', baseURL: 'https://api.example.invalid' };

    await settle(new QueryKeyClient({ ...options, fetch: pathServer.fetch }).get('/x?api_key=p&a=1'));
    await settle(
      new QueryKeyClient({ ...options, fetch: defaultServer.fetch, defaultQuery: { api_key: 'd' } }).get(
        '/x',
      ),
    );

    expect(pathServer.requests[0]?.url).toBe('https://api.example.invalid/x?api_key=k&a=1');
    expect(defaultServer.requests[0]?.url).toBe('https://api.example.invalid/x?api_key=d');
  });

  it('__security {} sends no credential with per-endpoint off', async () => {
    // With per-endpoint security off, methods carry no `__security`; the client's own requests,
    // such as an OAuth2 token request (task 44), still pass `{}`.
    const server = scriptServer();
    const client = buildClient(server.fetch, { apiKey: 'k', bearerToken: 't' });

    const sent = await sendOne(client, server, { __security: {} });

    expect(credentialsOf(sent)).toEqual({ authorization: null, 'x-api-key': null });
  });

  it('no __security sends every credential', async () => {
    const server = scriptServer();
    const client = buildClient(server.fetch, { apiKey: 'k', bearerToken: 't' });

    const sent = await sendOne(client, server);

    expect(credentialsOf(sent)).toEqual({ authorization: 'Bearer t', 'x-api-key': 'k' });
  });
});

/** A client whose SDK sets `client_settings.idempotency.header: Idempotency-Key` (F12 contract 7). */
class IdempotentClient extends BaseStainlexClient {
  protected override idempotencyHeader = 'Idempotency-Key';
}

/** Builds an idempotent client on the stand-in base URL with the fetch given. */
function buildIdempotentClient(fetch: Fetch, options: ClientOptions = {}): IdempotentClient {
  return new IdempotentClient({
    bearerToken: 'key',
    baseURL: 'https://api.example.invalid',
    fetch,
    ...options,
  });
}

/** The value of one header on each attempt the server received, `null` where it was absent. */
function headerOnEachAttempt(server: ScriptedServer, name: string): Array<string | null> {
  return server.requests.map((request) => request.headers.get(name));
}

describe('idempotency key (F12 contract 7, AN-M2a row 4)', () => {
  it('a retried POST sends one key three times', async () => {
    const server = scriptServer({ status: 503 }, { status: 503 });

    await settle(buildIdempotentClient(server.fetch).post('/x', { body: {} }));

    const keys = headerOnEachAttempt(server, 'idempotency-key');
    expect(keys).toHaveLength(3);
    expect(new Set(keys).size).toBe(1);
    expect(keys[0]).not.toBeNull();
  });

  it('a GET sends none', async () => {
    const server = scriptServer();

    await settle(buildIdempotentClient(server.fetch).get('/x'));

    expect(headerOnEachAttempt(server, 'idempotency-key')).toEqual([null]);
  });

  it("idempotencyKey 'k' is kept", async () => {
    const server = scriptServer({ status: 503 });

    await settle(buildIdempotentClient(server.fetch).post('/x', { idempotencyKey: 'k' }));

    expect(headerOnEachAttempt(server, 'idempotency-key')).toEqual(['k', 'k']);
  });

  it('the key matches ^stainless-node-retry-[0-9a-f-]{36}$', async () => {
    const server = scriptServer();

    await settle(buildIdempotentClient(server.fetch).delete('/x'));

    expect(headerOnEachAttempt(server, 'idempotency-key')[0]).toMatch(/^stainless-node-retry-[0-9a-f-]{36}$/);
  });

  it('an explicit header beats the generated key', async () => {
    const server = scriptServer();

    await settle(buildIdempotentClient(server.fetch).patch('/x', { headers: { 'Idempotency-Key': 'mine' } }));

    expect(headerOnEachAttempt(server, 'idempotency-key')).toEqual(['mine']);
  });

  it('a client with no idempotency header sends no key on a POST', async () => {
    const server = scriptServer();

    await settle(buildClient(server.fetch).post('/x'));

    expect(headerOnEachAttempt(server, 'idempotency-key')).toEqual([null]);
  });
});

describe('retry visibility headers (F12 contract 8, AN-M2a row 5)', () => {
  it('retry counts go 0, 1, 2', async () => {
    const server = scriptServer({ status: 503 }, { status: 503 });

    await settle(buildClient(server.fetch).get('/x'));

    expect(headerOnEachAttempt(server, 'x-stainless-retry-count')).toEqual(['0', '1', '2']);
  });

  it('timeout 2500 sends X-Stainless-Timeout: 2', async () => {
    const server = scriptServer();

    await settle(buildClient(server.fetch).get('/x', { timeout: 2500 }));

    expect(headerOnEachAttempt(server, 'x-stainless-timeout')).toEqual(['2']);
  });

  it("a call that sets no timeout sends no X-Stainless-Timeout, whatever the client's own (ruling OD-42)", async () => {
    const server = scriptServer();

    await settle(buildClient(server.fetch, { timeout: 60000 }).get('/x'));

    expect(headerOnEachAttempt(server, 'x-stainless-timeout')).toEqual([null]);
  });

  it('a call timeout of 0 sends no X-Stainless-Timeout', async () => {
    const server = scriptServer();

    await settle(buildClient(server.fetch).get('/x', { timeout: 0 }));

    expect(headerOnEachAttempt(server, 'x-stainless-timeout')).toEqual([null]);
  });

  it("a caller's retry count is kept", async () => {
    const server = scriptServer({ status: 503 });

    await settle(
      buildClient(server.fetch).get('/x', {
        headers: { 'X-Stainless-Retry-Count': '7', 'X-Stainless-Timeout': '9' },
      }),
    );

    expect(headerOnEachAttempt(server, 'x-stainless-retry-count')).toEqual(['7', '7']);
    expect(headerOnEachAttempt(server, 'x-stainless-timeout')).toEqual(['9', '9']);
  });
});

describe('User-Agent and platform headers (F18 contract 9, AN-M2a rows 3 and 8)', () => {
  it('User-Agent is <client class>/JS <VERSION>: StandInClient/JS 0.1.0-alpha.1', async () => {
    const server = scriptServer();

    await settle(buildClient(server.fetch).get('/x'));

    expect(headerOnEachAttempt(server, 'user-agent')).toEqual(['StandInClient/JS 0.1.0-alpha.1']);
  });

  it('every attempt sends the six platform headers, js, 0.1.0-alpha.1 and node among them', async () => {
    const server = scriptServer({ status: 503 });

    await settle(buildClient(server.fetch).get('/x'));

    const platform = getPlatformHeaders();
    for (const [name, value] of Object.entries(platform)) {
      expect(headerOnEachAttempt(server, name)).toEqual([value, value]);
    }
    expect(Object.keys(platform)).toHaveLength(6);
    expect(platform).toMatchObject({
      'X-Stainless-Lang': 'js',
      'X-Stainless-Package-Version': '0.1.0-alpha.1',
      'X-Stainless-Runtime': 'node',
    });
  });

  it("a caller's User-Agent and X-Stainless-OS are kept", async () => {
    const server = scriptServer();

    await settle(
      buildClient(server.fetch).get('/x', { headers: { 'User-Agent': 'mine/1', 'X-Stainless-OS': 'Plan9' } }),
    );

    expect(headerOnEachAttempt(server, 'user-agent')).toEqual(['mine/1']);
    expect(headerOnEachAttempt(server, 'x-stainless-os')).toEqual(['Plan9']);
  });
});

describe('fetch and fetchOptions (F18 contract 7, AN client.ts:948-949)', () => {
  /** Builds a fetch that records the raw `init` of each attempt, then answers 200 `{}`. */
  /** A fetch that records the init of each attempt. */
  type InitRecorder = { fetch: Fetch; inits: Array<RequestInit | undefined> };

  function recordInits(): InitRecorder {
    const inits: Array<RequestInit | undefined> = [];
    return {
      inits,
      fetch: (_url, init): Promise<Response> => {
        inits.push(init);
        return Promise.resolve(new Response('{}', { headers: { 'content-type': 'application/json' } }));
      },
    };
  }

  it('fetchOptions {keepalive: true} reaches fetch, and the per-request value wins', async () => {
    const recorder = recordInits();
    const client = buildClient(recorder.fetch, { fetchOptions: { keepalive: true, cache: 'no-store' } });

    await settle(client.get('/x'));
    await settle(client.get('/x', { fetchOptions: { keepalive: false } }));

    expect(recorder.inits[0]).toMatchObject({ keepalive: true, cache: 'no-store' });
    expect(recorder.inits[1]).toMatchObject({ keepalive: false, cache: 'no-store' });
    expect(client.fetchOptions).toEqual({ keepalive: true, cache: 'no-store' });
  });

  it('withOptions carries fetchOptions, and an override replaces them', async () => {
    const recorder = recordInits();
    const client = buildClient(recorder.fetch, { fetchOptions: { keepalive: true } });

    await settle(client.withOptions({}).get('/x'));
    await settle(client.withOptions({ fetchOptions: { cache: 'no-store' } }).get('/x'));

    expect(recorder.inits[0]).toMatchObject({ keepalive: true });
    expect(recorder.inits[1]).toMatchObject({ cache: 'no-store' });
    expect(recorder.inits[1]).not.toHaveProperty('keepalive');
  });

  it('a custom fetch is called with this undefined', async () => {
    const receivers: unknown[] = [];
    const fetch = function (this: unknown): Promise<Response> {
      receivers.push(this);
      return Promise.resolve(new Response('{}', { headers: { 'content-type': 'application/json' } }));
    };

    await settle(buildClient(fetch).get('/x'));

    expect(receivers).toEqual([undefined]);
  });
});

describe('logging (F18 contract 8, AN-M2a row 9)', () => {
  /** A logger that records each line as `<level> <message>`, then its details as JSON. */
  type LineRecorder = Logger & { lines: string[] };

  function recordLines(): LineRecorder {
    const lines: string[] = [];
    const recordAt =
      (level: string) =>
      (message: string, ...rest: unknown[]): void => {
        lines.push([`${level} ${message}`, ...rest.map((value) => JSON.stringify(value))].join(' '));
      };
    return {
      lines,
      error: recordAt('error'),
      warn: recordAt('warn'),
      info: recordAt('info'),
      debug: recordAt('debug'),
    };
  }

  /** The lines with each attempt ID renamed `#1`, `#2`, … in order of first appearance. */
  function numberIDs(lines: readonly string[]): string[] {
    const ids: string[] = [];
    return lines.map((line) =>
      line.replace(/log_\d+/g, (id) => {
        if (!ids.includes(id)) {
          ids.push(id);
        }
        return `#${ids.indexOf(id) + 1}`;
      }),
    );
  }

  it('STAINLEX_LOG=debug logs, the logLevel option beats it, and logLevel off logs nothing', async () => {
    vi.stubEnv('STAINLEX_LOG', 'debug');
    const fromEnv = recordLines();
    const silenced = recordLines();

    await settle(buildClient(scriptServer().fetch, { logger: fromEnv }).get('/x'));
    await settle(buildClient(scriptServer().fetch, { logger: silenced, logLevel: 'off' }).get('/x'));
    vi.unstubAllEnvs();

    expect(fromEnv.lines[0]).toMatch(/^debug \[log_\d+\] sending request /);
    expect(silenced.lines).toEqual([]);
  });

  it('defaults to warn, and a bad value is warned about and ignored', () => {
    vi.stubEnv('STAINLEX_LOG', 'chatty');
    const logger = recordLines();

    const client = buildClient(scriptServer().fetch, { logger });
    vi.unstubAllEnvs();

    expect(client.logLevel).toBe('warn');
    expect(logger.lines).toEqual([
      `warn process.env['STAINLEX_LOG'] was set to "chatty", expected one of ["off","error","warn","info","debug"]`,
    ]);
  });

  it('logs a retried attempt with the first attempt ID, and the bearer token as ***', async () => {
    const logger = recordLines();
    const server = scriptServer({ status: 503, headers: { 'x-request-id': 'req_1' } });

    await settle(buildClient(server.fetch, { logger, logLevel: 'debug', maxRetries: 1 }).get('/x'));

    const lines = numberIDs(logger.lines);
    expect(lines.map((line) => line.split(' {')[0])).toEqual([
      'debug [#1] sending request',
      'info [#1, x-request-id req_1] GET https://api.example.invalid/x: 503 after 0ms, retrying (1 left)',
      'debug [#1] response 503, retrying (1 left)',
      'debug [#2] sending request',
      'info [#2, retry of #1] GET https://api.example.invalid/x: 200 after 0ms',
      'debug [#2] response 200',
      'debug [#2] response parsed',
    ]);
    expect(lines[3]).toContain('"retryOf":"#1"');
    expect(logger.lines[0]).toContain('"authorization":"***"');
    expect(logger.lines.join(' ')).not.toContain('Bearer key');
  });

  it('logs a connection failure that is not retried, and a status error that is not retryable', async () => {
    const logger = recordLines();
    const client = buildClient(
      scriptServer(new TypeError('fetch failed'), { status: 400, body: 'bad' }).fetch,
      {
        logger,
        logLevel: 'info',
        maxRetries: 0,
      },
    );

    await settle(client.get('/x'));
    await settle(client.get('/x'));

    expect(numberIDs(logger.lines)).toEqual([
      'info [#1] GET https://api.example.invalid/x: no response (connection failed) after 0ms, giving up (no retries left)',
      'info [#2] GET https://api.example.invalid/x: 400 after 0ms, giving up (not retryable)',
    ]);
  });

  it('withOptions carries the logger and the log level, even one read from STAINLEX_LOG', async () => {
    const logger = recordLines();
    vi.stubEnv('STAINLEX_LOG', 'info');
    const client = buildClient(scriptServer().fetch, { logger });
    vi.unstubAllEnvs();

    await settle(client.withOptions({}).get('/x'));

    expect(numberIDs(logger.lines)).toEqual(['info [#1] GET https://api.example.invalid/x: 200 after 0ms']);
  });
});

describe('the browser guard, as the stand-ins write it: dangerous_allow with one browser header (F21, M2c task 117)', () => {
  /** Makes this Node runtime browser-like for one test: a `window` with a `document`, and a `navigator`. */
  function stubBrowser(): void {
    vi.stubGlobal('window', { document: {} });
    if (!Reflect.has(globalThis, 'navigator')) {
      vi.stubGlobal('navigator', { userAgent: 'test' });
    }
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('in Node, construction never throws and no browser header is sent', async () => {
    const server = scriptServer();

    await settle(buildClient(server.fetch).get('/x'));

    expect(server.requests[0]?.headers.has('X-Stainlex-Browser')).toBe(false);
  });

  it('browser-like without dangerouslyAllowBrowser, construction throws StainlexError naming the option', () => {
    stubBrowser();

    expect(() => buildClient(scriptServer().fetch)).toThrow(StainlexError);
    expect(() => buildClient(scriptServer().fetch)).toThrow(/dangerouslyAllowBrowser: true/);
  });

  it('browser-like with dangerouslyAllowBrowser true, the client sends its request with the browser header after the platform headers', async () => {
    stubBrowser();
    const server = scriptServer();
    const client = buildClient(server.fetch, { dangerouslyAllowBrowser: true });

    await settle(client.get('/x'));

    expect(server.requests[0]?.headers.get('X-Stainlex-Browser')).toBe('1');
  });

  it('withOptions keeps dangerouslyAllowBrowser, so a copy built in a browser does not throw', () => {
    stubBrowser();
    const client = buildClient(scriptServer().fetch, { dangerouslyAllowBrowser: true });

    expect(() => client.withOptions({ maxRetries: 0 })).not.toThrow();
  });
});
