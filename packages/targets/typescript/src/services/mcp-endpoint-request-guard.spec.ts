import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  guardClient,
  type RequestGuard,
  type SendingClient,
} from '../../runtime/mcp-server/src/endpoint-request-guard.js';
import {
  createCallPolicy,
  type McpMethod,
  narrowPolicy,
} from '../../runtime/mcp-server/src/methods-resolver.js';
import { overridingHeaderPattern } from '../../runtime/mcp-server/src/request-rules.js';
import { SecretMask } from '../../runtime/mcp-server/src/secret-mask.js';

import { withheldHeaderPattern } from '../constants/mcp-withheld-header.constant.js';

/** The one place an endpoint tool's requests pass, where the server's policy judges each (F31, D199, M9 task 771). */

/** Names a method after its request, such as `get /pets/{id}`. */
const toMethod = (request: string, isExposed = true): McpMethod => {
  const [httpMethod = '', httpPath = ''] = request.split(' ');
  return { callName: `client.${request}`, name: request, httpMethod, httpPath, isExposed };
};
const methods = [
  toMethod('get /pets/{id}'),
  toMethod('get /pets/secret', false),
  toMethod('post /pets'),
  toMethod('delete /pets/{id}'),
];
const policy = createCallPolicy(methods, { blockedMethods: ['^delete'] });
const baseUrl = 'https://api.example/v1';

/** The hook that the SDK's client does not declare as public. */
interface IPreparingClient extends SendingClient {
  prepareRequest: (request: RequestInit, context: object) => Promise<void>;
}

/** The status of an answer, and why the request was refused, if it was. */
type Outcome = readonly [number, string | undefined];

const fetchMock = vi.fn<SendingClient['fetchWithTimeout']>();
let client: IPreparingClient;
let mask: SecretMask;
let guard: RequestGuard;

/** Has the guarded client send a request, to a path of the API or a whole URL. */
async function send(path: string, init: RequestInit = {}): Promise<Outcome> {
  const url = path.startsWith('/') ? `${baseUrl}${path}` : path;
  const answer = await client.fetchWithTimeout(url, init, 1000, new AbortController());
  return [answer.status, guard.findCause({ headers: answer.headers })?.message];
}

/** Lists the requests that were really sent. */
const listSent = (): string[] =>
  fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? 'get'} ${url}`);

const refused = [403, expect.any(String)];

beforeEach(() => {
  fetchMock.mockReset().mockImplementation(() => Promise.resolve(new Response('ok')));
  client = {
    baseURL: baseUrl,
    fetchWithTimeout: fetchMock,
    prepareRequest: (): Promise<void> => Promise.resolve(),
  };
  mask = new SecretMask();
  guard = guardClient(client, {
    policy,
    mask,
    credentialHeaders: ['X-Key'],
    credentialQueryNames: ['key'],
  });
});

/** The error of `fetch` for a connection that failed with a code of the system. */
const toFetchError = (code: string): TypeError =>
  new TypeError('fetch failed', { cause: Object.assign(new Error(code), { code }) });

/** A request with the signal of its call, and an answer that never comes. */
const loseAnswer = (init: RequestInit, code = 'ECONNRESET'): RequestInit => {
  fetchMock.mockRejectedValueOnce(toFetchError(code));
  return { signal: new AbortController().signal, ...init };
};

const isSent = ({ signal }: RequestInit): boolean =>
  signal instanceof AbortSignal && guard.isSent(signal);

describe('guardClient, when no answer comes (F31, D199, M9 task 771)', () => {
  it('answers for a write that may have been carried out, so that the client does not send it again', async () => {
    const request = loseAnswer({ method: 'post' });
    const answer = await client.fetchWithTimeout(
      `${baseUrl}/pets`,
      request,
      1000,
      new AbortController(),
    );

    expect(answer.headers.get('x-should-retry')).toBe('false');
    expect(guard.findCause({ headers: answer.headers })?.message).toBe('Connection error.');
    expect(isSent(request)).toBe(true);
  });

  it('says so of a request that ran out of time', async () => {
    fetchMock.mockImplementationOnce((_url, _init, _milliseconds, attempt) => {
      attempt.abort();
      return Promise.reject(new DOMException('aborted', 'AbortError'));
    });

    expect((await send('/pets', { method: 'post' }))[1]).toBe('Request timed out.');
  });

  it.each<[string, RequestInit]>([
    ['a GET', {}],
    ['a PUT', { method: 'put' }],
    ['a DELETE', { method: 'delete' }],
    ['a POST with the idempotency header', { method: 'post', headers: { 'Idempotency-Key': 'a' } }],
  ])('leaves %s to the client, which may send it again', async (_what, init) => {
    client = {
      baseURL: baseUrl,
      idempotencyHeader: 'Idempotency-Key',
      fetchWithTimeout: fetchMock,
      prepareRequest: (): Promise<void> => Promise.resolve(),
    };
    const requests = ['get /pets', 'put /pets', 'delete /pets', 'post /pets'];
    guard = guardClient(client, {
      policy: createCallPolicy(
        requests.map((text) => toMethod(text)),
        {},
      ),
      mask,
      credentialHeaders: [],
      credentialQueryNames: [],
    });
    const request = loseAnswer(init);

    await expect(send('/pets', request)).rejects.toThrow('fetch failed');
    expect(isSent(request)).toBe(true);
  });

  it('knows a request that never left, which may be sent again', async () => {
    const request = loseAnswer({ method: 'post' }, 'ECONNREFUSED');

    await expect(send('/pets', request)).rejects.toThrow('fetch failed');
    expect(isSent(request)).toBe(false);
  });

  it('leaves a call that its client cancelled as it is', async () => {
    const request = { ...loseAnswer({ method: 'post' }), signal: AbortSignal.abort() };

    await expect(send('/pets', request)).rejects.toThrow('fetch failed');
  });

  it('counts a write as sent when the redirect after it leads nowhere', async () => {
    const headers = { location: 'https://files.example/a' };
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 303, headers }));
    const request = { method: 'post', signal: new AbortController().signal };

    expect(await send('/pets', request)).toEqual(refused);
    expect(isSent(request)).toBe(true);
  });
});

describe('guardClient (F31, D199, M9 task 771)', () => {
  it('sends what the policy allows, and hides the credentials it carries', async () => {
    const headers = { authorization: 'Bearer token-1234', 'x-key': 'key-value-1' };

    expect(await send('/pets/1?key=query-value', { headers })).toEqual([200, undefined]);
    expect(mask.maskText('token-1234 key-value-1 query-value')).toMatch(/^[* ]+$/u);
  });

  it.each<[string, string, RequestInit]>([
    ['a blocked method', '/pets/1', { method: 'delete' }],
    ['a hidden method that an argument spells', '/pets/secret', {}],
    ['a hidden method in another case', '/pets/SECRET', {}],
    ['a path that leaves the API', '/../admin', {}],
    ['another host', 'https://other.example/v1/pets/1', {}],
    ['another method in the query', '/pets/1?_method=DELETE', {}],
    ['another method in a header', '/pets/1', { headers: { 'X-HTTP_Method-Override': 'DELETE' } }],
    ['another path in a header', '/pets/1', { headers: { 'x-original-url': '/admin' } }],
    ['another sender in a header', '/pets/1', { headers: { 'X-Forwarded-For': '10.0.0.1' } }],
    [
      'another method in a form',
      '/pets',
      { method: 'post', body: new URLSearchParams('_method=delete') },
    ],
    [
      'another method in a form without a type',
      '/pets',
      { method: 'post', body: '_method=delete' },
    ],
    [
      'another method in JSON',
      '/pets',
      {
        method: 'post',
        body: '{"_method":"DELETE"}',
        headers: { 'content-type': 'application/json' },
      },
    ],
    [
      'a form that cannot be read',
      '/pets',
      { method: 'post', body: 'a', headers: { 'content-type': 'multipart/form-data' } },
    ],
  ])('refuses %s, and sends nothing', async (_what, path, init) => {
    expect(await send(path, init)).toEqual(refused);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends JSON with that name deeper inside', async () => {
    const headers = { 'content-type': 'application/json' };
    const body = '{"pet":{"_method":"a"}}';

    expect(await send('/pets', { method: 'post', headers, body })).toEqual([200, undefined]);
    expect(fetchMock.mock.calls[0]?.[1]?.body).toBe(body);
  });

  it('refuses an argument that leads out of its place in the path, with no permission set', async () => {
    const open = createCallPolicy([toMethod('delete /pets/{id}/photo')], {});
    guard = guardClient(client, {
      policy: open,
      mask,
      credentialHeaders: [],
      credentialQueryNames: [],
    });
    const request = { method: 'delete' };
    await client.prepareRequest(request, { options: { path: '/pets/../photo', method: 'delete' } });

    // What the client makes of that path.
    expect(await send('/photo', request)).toEqual(refused);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['/pets/a%5Cb', '/pets/a%3Fb%23c%252F'])(
    'says that %s cannot be a path, and blames no permission',
    async (path) => {
      expect(await send(path)).toEqual([403, expect.stringMatching(/No permission changes that/u)]);
      expect(await send('/pets/1', { method: 'delete' })).toEqual([
        403,
        expect.stringContaining('--code-blocked-methods'),
      ]);
    },
  );

  it('follows five redirects and no more', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(new Response(null, { status: 307, headers: { location: '/v1/pets/2' } })),
    );

    expect(await send('/pets/1')).toEqual([403, expect.stringContaining('lead nowhere')]);
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it.each([
    ...['Host', 'Forwarded', 'X-Forwarded-For', 'X-Real-IP', 'X-Method', 'X-HTTP-Method'],
    ...['HTTP-Method-Override', 'X-Original-URL', 'X-Rewrite-URL', 'X-Request-ID', 'Method'],
  ])('has the generator withhold the header %s when the server refuses it', (header) => {
    const name = header.toLowerCase();

    expect(withheldHeaderPattern.test(name)).toBe(overridingHeaderPattern.test(name));
  });

  it('judges by what a caller limits itself to, too', async () => {
    guard = guardClient(client, {
      policy: narrowPolicy(policy, methods, { blockedMethods: ['^post'] }),
      mask,
      credentialHeaders: [],
      credentialQueryNames: [],
    });

    expect(await send('/pets', { method: 'post' })).toEqual(refused);
  });

  it('judges each redirect before it follows it', async () => {
    const redirect = (location: string): void => {
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 302, headers: { location } }));
    };
    redirect('/v1/pets/2');
    expect(await send('/pets', { method: 'post', body: '{}' })).toEqual([200, undefined]);
    expect(listSent()).toEqual([`post ${baseUrl}/pets`, `GET ${baseUrl}/pets/2`]);

    redirect('/v1/pets/secret');
    expect(await send('/pets/1')).toEqual(refused);
    redirect('https://files.example/a');
    expect(await send('/pets/1')).toEqual([403, expect.stringContaining('another address')]);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('takes no 403 of the API for a refusal of its own', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ message: 'no' }, { status: 403 }));

    expect(await send('/pets/1')).toEqual([403, undefined]);
  });

  it("lets the client's own token request through, and nothing that only looks like one", async () => {
    const tokenUrl = 'https://auth.example/token';
    const body = new URLSearchParams({ grant_type: 'client_credentials' });
    const request = { method: 'post', body };
    await client.prepareRequest(request, { options: { path: tokenUrl, method: 'post', body } });

    expect(await send(tokenUrl, request)).toEqual([200, undefined]);
    // The same request, which the client did not prepare.
    expect(await send(tokenUrl, { ...request })).toEqual(refused);
  });

  it('ends an answer that is larger than a call may read', async () => {
    const chunk = new Uint8Array(8 * 1024 * 1024);
    const body = new ReadableStream<Uint8Array>({
      pull: (controller): void => {
        controller.enqueue(chunk);
      },
    });
    fetchMock.mockResolvedValueOnce(new Response(body));
    const controller = new AbortController();
    const answer = await client.fetchWithTimeout(`${baseUrl}/pets/1`, {}, 1000, controller);

    await expect(answer.text()).rejects.toThrow(/larger than 8 MB/u);
  });
});
