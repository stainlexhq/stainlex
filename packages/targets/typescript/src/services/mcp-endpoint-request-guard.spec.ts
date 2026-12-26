import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  guardClient,
  type SendingClient,
} from '../../runtime/mcp-server/src/endpoint-request-guard.js';
import {
  createCallPolicy,
  type McpMethod,
  narrowPolicy,
} from '../../runtime/mcp-server/src/methods-resolver.js';
import { SecretMask } from '../../runtime/mcp-server/src/secret-mask.js';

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
let findRefusal: ReturnType<typeof guardClient>;

/** Has the guarded client send a request, to a path of the API or a whole URL. */
async function send(path: string, init: RequestInit = {}): Promise<Outcome> {
  const url = path.startsWith('/') ? `${baseUrl}${path}` : path;
  const answer = await client.fetchWithTimeout(url, init, 1000, new AbortController());
  return [answer.status, findRefusal({ headers: answer.headers })];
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
  findRefusal = guardClient(client, {
    policy,
    mask,
    credentialHeaders: ['X-Key'],
    credentialQueryNames: ['key'],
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
    [
      'another method in a form',
      '/pets',
      { method: 'post', body: new URLSearchParams('_method=delete') },
    ],
  ])('refuses %s, and sends nothing', async (_what, path, init) => {
    expect(await send(path, init)).toEqual(refused);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses an argument that leads out of its place in the path, with no permission set', async () => {
    const open = createCallPolicy([toMethod('delete /pets/{id}/photo')], {});
    findRefusal = guardClient(client, {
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

  it('judges by what a caller limits itself to, too', async () => {
    findRefusal = guardClient(client, {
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

    await expect(answer.text()).rejects.toThrow(/larger than 32 MB/u);
  });
});
