import { request as sendRequest, type OutgoingHttpHeaders } from 'node:http';
import { connect } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { brotliCompressSync, deflateSync, gzipSync } from 'node:zlib';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type ICodeGate,
  type ICodeModules,
  type IFakePetstore,
  type IPermissions,
  loadCodeModules,
  startFakePetstore,
} from './mcp-code-session.js';
import { buildPetstoreServer, removePetstoreServer } from './mcp-petstore.js';

/**
 * The gate of the generated MCP server's code tool (F31, M9 task 778; D195): the one address the sandbox can reach. The
 * specs send it raw requests, as hostile code would, without the SDK's client and without a sandbox.
 */

const scratchName = 'mcp gate';
const apiKey = 'sk-live-0123456789abcdef';

interface IGateAnswer {
  status: number;
  headers: NodeJS.Dict<string | string[]>;
  body: string;
}

let modules: ICodeModules;
let petstore: IFakePetstore;
let gate: ICodeGate;

async function openGate(permissions: IPermissions = {}): Promise<ICodeGate> {
  const { openCodeGate, createCallPolicy, mcpMethods, ApiClient, SecretMask, clientHeaders } =
    modules;
  const mask = new SecretMask();
  mask.add(apiKey);
  return openCodeGate({
    client: new ApiClient({ defaultHeaders: clientHeaders }),
    policy: createCallPolicy(mcpMethods, permissions),
    mask,
  });
}

/** Sends one request to a gate, exactly as given: nothing is normalised or added. */
function send(
  method: string,
  path: string,
  options: { headers?: OutgoingHttpHeaders; body?: string | Buffer; to?: ICodeGate } = {},
): Promise<IGateAnswer> {
  const { headers = {}, body, to = gate } = options;
  const { pathname } = new URL(to.url);
  return new Promise((resolve, reject) => {
    const call = sendRequest(
      { host: '127.0.0.1', port: to.port, method, path: `${pathname}${path}`, headers },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('error', reject);
        response.on('end', () => {
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body: Buffer.concat(chunks).toString(),
          });
        });
      },
    );
    call.on('error', reject);
    call.end(body);
  });
}

/** Writes bytes to the gate's port and gives everything it answers. */
function sendRaw(text: string): Promise<string> {
  return new Promise((resolve, reject) => {
    let answer = '';
    const socket = connect(gate.port, '127.0.0.1', () => socket.end(text));
    socket.on('data', (chunk: Buffer) => (answer += chunk.toString()));
    socket.on('close', () => {
      resolve(answer);
    });
    socket.on('error', reject);
  });
}

const formType = 'application/x-www-form-urlencoded';
const multipartType = 'multipart/form-data; boundary=edge';

/** Writes a form with one field as multipart. */
const toMultipart = (name: string, value: string): string =>
  `--edge\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n--edge--\r\n`;

/** The tests of the forms that code sends, which can hold a field that chooses another method. */
function describeForms(): void {
  describe('a form', () => {
    it.each<[string, OutgoingHttpHeaders, string | Buffer, RegExp]>([
      [
        'chooses another method',
        { 'Content-Type': formType },
        'name=Rex&_method=DELETE',
        /another HTTP method/u,
      ],
      [
        'chooses one in several parts',
        { 'Content-Type': multipartType },
        toMultipart('_method', 'DELETE'),
        /another HTTP method/u,
      ],
      ['chooses one and has no type', {}, '_method=DELETE', /another HTTP method/u],
      [
        'is compressed',
        { 'Content-Type': formType, 'Content-Encoding': 'gzip' },
        gzipSync('name=Rex'),
        /cannot be read/u,
      ],
      ['is broken', { 'Content-Type': multipartType }, 'name=Rex', /cannot be read/u],
      [
        'is too long',
        { 'Content-Type': formType },
        `name=${'x'.repeat(8 * 1024 * 1024)}`,
        /larger than 8 MB/u,
      ],
    ])('refuses a form that %s', async (_what, headers, form, reason) => {
      const { status, body } = await send('POST', '/pets', { headers, body: form });

      expect(status).toBe(403);
      expect(body).toMatch(reason);
      expect(petstore.calls).toEqual([]);
    });

    it.each<[string, OutgoingHttpHeaders, string]>([
      ['a form', { 'Content-Type': formType }, 'name=R%65x+%C3%A9&&tag=&method=a'],
      [
        'a form in several parts',
        { 'Content-Type': multipartType },
        toMultipart('photo', '_method'),
      ],
      ['a chunked form', { 'Content-Type': formType, 'Transfer-Encoding': 'chunked' }, 'name=Rex'],
      ['an empty form', { 'Content-Type': formType }, ''],
      ['JSON', { 'Content-Type': 'application/json' }, '{"name":"Rex"}'],
    ])('sends %s on unchanged', async (_what, headers, text) => {
      expect((await send('POST', '/pets', { headers, body: text })).status).toBe(200);
      expect(petstore.calls[0]?.body.toString()).toBe(text);
      expect(petstore.calls[0]?.headers['content-type']).toBe(headers['Content-Type']);
    });

    it('holds only so much of forms at once, and has room again when they are sent', async () => {
      const headers = { 'Content-Type': formType };
      const body = `name=${'x'.repeat(7 * 1024 * 1024)}`;
      const held = Promise.withResolvers<undefined>();
      petstore.answer = (response): void => {
        void held.promise.then(() => response.end('{}'));
      };
      const first = Array.from({ length: 4 }, () => send('POST', '/pets', { headers, body }));
      await vi.waitFor(() => {
        expect(petstore.calls).toHaveLength(4);
      }, 20_000);
      const refused = await send('POST', '/pets', { headers, body });
      held.resolve(undefined);

      expect(refused.status).toBe(403);
      expect(refused.body).toMatch(/fewer at once/u);
      expect((await Promise.all(first)).map(({ status }) => status)).toEqual([200, 200, 200, 200]);
      expect((await send('POST', '/pets', { headers, body })).status).toBe(200);
    });
  });
}

const jsonType = 'application/json';
const relatedType = 'multipart/related; boundary=edge';

/** Writes one part of a body in several parts, with a header of its own. */
const toPart = (header: string): string => `--edge\r\n${header}\r\n\r\nDELETE\r\n--edge--\r\n`;

/** The tests of JSON and of the other bodies in several parts, in which some APIs read fields too. */
function describeFieldsOfOtherBodies(): void {
  describe('a body with fields that is not a form', () => {
    it.each<[string, OutgoingHttpHeaders, string, RegExp]>([
      [
        'JSON',
        { 'Content-Type': jsonType },
        '{"name":"Rex","_method":"DELETE"}',
        /another HTTP method/u,
      ],
      [
        'JSON that escapes the name',
        { 'Content-Type': 'Application/JSON; charset=utf-8' },
        String.raw`{"\u005fmethod":"DELETE"}`,
        /another HTTP method/u,
      ],
      [
        'JSON of another kind',
        { 'Content-Type': 'application/vnd.api+json' },
        '{"_method":null}',
        /another HTTP method/u,
      ],
      ['JSON that is broken', { 'Content-Type': jsonType }, '{"name":', /cannot be read/u],
      [
        'JSON that is compressed',
        { 'Content-Type': jsonType, 'Content-Encoding': 'gzip' },
        '{}',
        /cannot be read/u,
      ],
      [
        'JSON that is too long',
        { 'Content-Type': jsonType },
        `"${'x'.repeat(8 * 1024 * 1024)}"`,
        /larger than 8 MB/u,
      ],
      [
        'a part with a name',
        { 'Content-Type': relatedType },
        toPart('Content-Disposition: inline; name="_method"'),
        /another HTTP method/u,
      ],
      [
        'a part with an identifier',
        { 'Content-Type': 'multipart/mixed; boundary="edge"' },
        toPart('Content-ID: <_method>'),
        /another HTTP method/u,
      ],
      [
        'a part whose name is encoded',
        { 'Content-Type': relatedType },
        toPart("Content-Disposition: inline; name*=utf-8''a"),
        /cannot be read/u,
      ],
      [
        'one line of JSON Lines',
        { 'Content-Type': 'application/jsonl' },
        '{"_method":"DELETE"}\n',
        /another HTTP method/u,
      ],
      [
        'one line of NDJSON',
        { 'Content-Type': 'application/x-ndjson' },
        '{"_method":"DELETE"}',
        /another HTTP method/u,
      ],
      [
        'one document over several lines, sent as JSON Lines',
        { 'Content-Type': 'application/jsonl' },
        '{\n"_method":"DELETE"\n}',
        /another HTTP method/u,
      ],
      [
        'one broken line of JSON Lines',
        { 'Content-Type': 'application/jsonl' },
        '{"a":\n',
        /cannot be read/u,
      ],
      ['no part', { 'Content-Type': relatedType }, 'name', /cannot be read/u],
      ['parts without a boundary', { 'Content-Type': 'multipart/mixed' }, 'a', /cannot be read/u],
    ])('is refused when it is %s', async (_what, headers, text, reason) => {
      const { status, body } = await send('POST', '/pets', { headers, body: text });

      expect(status).toBe(403);
      expect(body).toMatch(reason);
      expect(petstore.calls).toEqual([]);
    });

    it.each<[string, string, string]>([
      ['spaces and escapes', jsonType, String.raw` { "name" : "Rex", "n": 1.0e2 } `],
      ['the name deeper inside', jsonType, '{"pet":{"_method":"a"},"list":[{"_method":"a"}]}'],
      ['the name as a value', jsonType, '{"name":"_method","list":["_method"]}'],
      ['a list', jsonType, '[{"_method":"a"}]'],
      ['a text', jsonType, '"_method"'],
      ['nothing', jsonType, ''],
      ['several lines', 'application/jsonl', '{"a":1}\n{"_method":"a"}\r\n\n[2]\n'],
      ['several lines', 'application/x-ndjson', '{ "a": "é" }\n{"a":2}'],
      ['one line', 'application/x-ndjson', '{"a":1}\n'],
      [
        'parts',
        relatedType,
        '--edge\r\nContent-Type: application/json\r\n\r\n{"a":1}\r\n--edge\r\nContent-ID: <photo>\r\n' +
          'Content-Disposition: attachment; filename="a.png"; name="photo"\r\n\r\n_method\r\n--edge--\r\n',
      ],
    ])('goes on unchanged with %s in it', async (_what, type, text) => {
      const headers = { 'Content-Type': type };

      expect((await send('POST', '/pets', { headers, body: text })).status).toBe(200);
      expect(petstore.calls[0]?.body.toString()).toBe(text);
    });
  });
}

/** The tests of the time that one request may take. */
function describeTimeLimit(): void {
  describe('the time of a request', () => {
    let usual = 0;

    beforeEach(() => {
      usual = modules.sandboxLimits.requestMilliseconds;
      modules.sandboxLimits.requestMilliseconds = 1000;
    });

    afterEach(() => {
      modules.sandboxLimits.requestMilliseconds = usual;
    });

    it('ends a request that the API does not answer in time', async () => {
      let isBrokenOff = false;
      petstore.answer = (response): void => {
        response.on('close', () => (isBrokenOff = true));
      };
      const { status, body, headers } = await send('GET', '/pets');

      expect(usual).toBe(30_000);
      expect(status).toBe(504);
      expect(body).toMatch(/longer than 1 second/u);
      expect(headers['x-should-retry']).toBe('false');
      await vi.waitFor(() => {
        expect(isBrokenOff).toBe(true);
      });
    });

    it('ends an answer that has begun and does not end in time', async () => {
      petstore.answer = (response): void => {
        response.writeHead(200);
        response.write('waiting');
      };

      await expect(send('GET', '/pets')).rejects.toThrow();
      expect([...gate.problems]).toEqual([expect.stringMatching(/longer than 1 second/u)]);
    });

    it('ends a request whose form does not arrive in time', async () => {
      const { pathname } = new URL(gate.url);
      const headers = { 'Content-Type': formType, 'Content-Length': 9 };
      const status = await new Promise((resolve, reject) => {
        const call = sendRequest(
          { host: '127.0.0.1', port: gate.port, method: 'POST', path: `${pathname}/pets`, headers },
          (response) => {
            resolve(response.statusCode);
            call.destroy();
          },
        );
        call.on('error', reject);
        call.write('name=');
      });

      expect(status).toBe(504);
      expect(petstore.calls).toEqual([]);
    });
  });
}

/** The tests of an API that compresses its answers although it is asked not to. */
function describeCompressedAnswers(): void {
  describe('a compressed answer', () => {
    it.each<[string, (text: string) => Buffer]>([
      ['gzip', gzipSync],
      ['x-gzip', gzipSync],
      ['deflate', deflateSync],
      ['br', brotliCompressSync],
    ])('decodes an answer in %s and hides the credential in it', async (encoding, compress) => {
      const text = JSON.stringify({ name: 'é'.repeat(50_000), echo: apiKey });
      petstore.answer = (response): void => {
        response.writeHead(200, { 'content-encoding': encoding, 'x-trace': 'kept' });
        response.end(compress(text));
      };
      const { status, headers, body } = await send('GET', '/pets');

      expect(status).toBe(200);
      expect(body).toBe(text.replace(apiKey, '*'.repeat(apiKey.length)));
      expect(headers['x-trace']).toBe('kept');
      expect(headers).not.toHaveProperty('content-encoding');
      expect(headers).not.toHaveProperty('content-length');
    });

    it('passes on an answer that names an encoding and has no body', async () => {
      petstore.answer = (response): void => {
        response.writeHead(200, { 'content-encoding': 'gzip' }).end();
      };

      expect(await send('GET', '/pets')).toMatchObject({ status: 200, body: '' });
    });

    it('refuses an answer in an encoding it cannot decode', async () => {
      petstore.answer = (response): void => {
        response.writeHead(200, { 'content-encoding': 'zstd, gzip' }).end(apiKey);
      };
      const { status, body } = await send('GET', '/pets');

      expect(status).toBe(502);
      expect(body).toMatch(/compressed in a way.*zstd, gzip/u);
      expect(body).not.toContain(apiKey);
    });

    it('ends a compressed answer that is too long when decoded', async () => {
      petstore.answer = (response): void => {
        response.writeHead(200, { 'content-encoding': 'gzip' });
        response.end(gzipSync(Buffer.alloc(65 * 1024 * 1024)));
      };

      await expect(send('GET', '/pets')).rejects.toThrow();
      expect([...gate.problems]).toEqual([expect.stringMatching(/larger than 64 MB/u)]);
    });
  });
}

describe('the gate of the code sandbox (F31, M9 task 778)', { timeout: 60_000 }, () => {
  beforeAll(async () => {
    modules = loadCodeModules(await buildPetstoreServer(scratchName));
    petstore = await startFakePetstore();
  }, 300_000);

  beforeEach(async () => {
    vi.stubEnv('PETSTORE_API_KEY', apiKey);
    vi.stubEnv('PETSTORE_BASE_URL', petstore.url);
    vi.stubEnv('PETSTORE_REGION', 'eu');
    petstore.calls.length = 0;
    petstore.answer = null;
    gate = await openGate();
  });

  afterEach(async () => {
    await gate.close();
    vi.unstubAllEnvs();
  });

  afterAll(async () => {
    await petstore.close();
    removePetstoreServer(scratchName);
  });

  it('adds the credential and the default headers of the server, under the base path', async () => {
    const { status, body } = await send('GET', '/pets?tags=a&tags=b%20c');

    expect(status).toBe(200);
    expect(JSON.parse(body)).toHaveLength(2);
    const [call] = petstore.calls;
    // The repeated parameter arrives as it was written.
    expect(call?.url).toBe('/v1/pets?tags=a&tags=b%20c');
    expect(call?.headers).toMatchObject({
      authorization: `Bearer ${apiKey}`,
      'x-stainless-mcp': 'true',
      'x-region': 'eu',
    });
  });

  it('takes away a credential the code sends, under any spelling of its name', async () => {
    await send('GET', '/pets', {
      headers: {
        Authorization: 'Bearer of-someone-else',
        'Proxy-Authorization': 'Basic eA==',
        Cookie: 'session=1',
        'X-Stainless-MCP': 'false',
        X_Stainless_MCP: 'false',
        'X-Trace': 'kept',
      },
    });

    const headers = petstore.calls[0]?.headers;
    expect(headers).toMatchObject({
      authorization: `Bearer ${apiKey}`,
      'x-stainless-mcp': 'true',
      'x-trace': 'kept',
    });
    expect(headers).not.toHaveProperty('cookie');
    expect(headers).not.toHaveProperty('proxy-authorization');
    expect(headers).not.toHaveProperty('x_stainless_mcp');
  });

  it('sends on exactly the path the policy judged', async () => {
    const { host } = new URL(petstore.url);
    const paths = ['/pets/%7e1', '/pets/%c3%A9', "/pets/a'b", '/pets/a%2Fb', '/pets/{1}'];
    for (const path of paths) {
      await send('GET', path);
      await send('GET', `/__host/${host}/v1${path}`);
    }

    expect(petstore.calls.map(({ url }) => url)).toEqual(
      paths.flatMap((path) => [`/v1${path}`, `/v1${path}`]),
    );
  });

  it('refuses a raw client.delete to a blocked path', async () => {
    const restricted = await openGate({ blockedMethods: ['delete'] });
    try {
      const { status, body, headers } = await send('DELETE', '/pets/1', { to: restricted });

      expect(status).toBe(403);
      expect(body).toMatch(/do not allow DELETE \/pets\/1.*--code-blocked-methods/u);
      expect(headers['x-should-retry']).toBe('false');
      expect(petstore.calls).toEqual([]);
      expect((await send('GET', '/pets/1', { to: restricted })).status).toBe(200);
    } finally {
      await restricted.close();
    }
  });

  it('refuses a hidden method, and every spelling of a path that hides one', async () => {
    const paths = [
      '/vaults/rotate',
      '/vaults/%72otate',
      '/VAULTS/rotate',
      '/vaults/x/../rotate',
      '/vaults/x/%2e%2e/rotate',
      '//vaults/rotate',
      '/vaults%2Frotate',
      '/vaults\\rotate',
      '/vaults;x/rotate',
      '/__host/127.0.0.1/v1/vaults/rotate',
    ];
    const statuses = await Promise.all(
      paths.map(async (path) => (await send('POST', path)).status),
    );

    expect(statuses).toEqual(paths.map(() => 403));
    expect(petstore.calls).toEqual([]);
  });

  it('drops the headers and refuses the query that choose another method or path', async () => {
    const restricted = await openGate({ blockedMethods: ['delete'] });
    try {
      const headers = {
        'X-HTTP-Method-Override': 'DELETE',
        X_HTTP_Method_Override: 'DELETE',
        'X-HTTP-Method': 'DELETE',
        'X-Method-Override': 'DELETE',
        'X-Original-URL': '/v1/vaults/rotate',
        'X-Rewrite-URL': '/v1/vaults/rotate',
        'X-Forwarded-Host': 'example.com',
      };
      await send('POST', '/pets', { headers, body: '{}', to: restricted });

      expect(Object.keys(petstore.calls[0]?.headers ?? {}).join()).not.toMatch(
        /method|original|rewrite|forwarded/u,
      );
      expect((await send('POST', '/pets?_method=DELETE', { to: restricted })).status).toBe(403);
      expect((await send('POST', '/pets?%5Fmethod=DELETE', { to: restricted })).status).toBe(403);
    } finally {
      await restricted.close();
    }
  });

  describeForms();
  describeFieldsOfOtherBodies();

  it('refuses a gate route to an unmodelled host', async () => {
    const { status, body } = await send('GET', '/__host/evil.example/v1/pets');

    expect(status).toBe(403);
    expect(body).toMatch(/may call only 127\.0\.0\.1:\d+\/v1.*evil\.example/u);
    expect(petstore.calls).toEqual([]);
  });

  it("passes on a call that names the API's own host, under its base path only", async () => {
    const { host } = new URL(petstore.url);

    expect((await send('GET', `/__host/${host}/v1/pets?page=2`)).status).toBe(200);
    expect(petstore.calls[0]?.url).toBe('/v1/pets?page=2');
    expect((await send('GET', `/__host/${host}/v2/pets`)).status).toBe(403);
    expect((await send('GET', `/__host/${host}/v1secret/pets`)).status).toBe(403);
    expect(petstore.calls).toHaveLength(1);
  });

  it("serves only this call's sandbox", async () => {
    const other = await openGate();
    try {
      const { pathname } = new URL(other.url);
      const { port } = gate;
      const host = `127.0.0.1:${String(port)}`;
      const secret = new URL(gate.url).pathname;
      const requests = [
        `GET ${pathname}/pets HTTP/1.1\r\nHost: ${host}`,
        `GET /pets HTTP/1.1\r\nHost: ${host}`,
        `GET / HTTP/1.1\r\nHost: ${host}`,
        // A name another page gave this address.
        `GET ${secret}/pets HTTP/1.1\r\nHost: evil.example:${String(port)}`,
        `GET http://${host}${secret}/pets HTTP/1.1\r\nHost: ${host}`,
        `GET http://evil.example/ HTTP/1.1\r\nHost: evil.example`,
      ];
      for (const text of requests) {
        expect(await sendRaw(`${text}\r\nConnection: close\r\n\r\n`)).toMatch(/^HTTP\/1\.1 403 /u);
      }
      expect(await sendRaw(`CONNECT evil.example:443 HTTP/1.1\r\nHost: ${host}\r\n\r\n`)).toBe('');
      expect(petstore.calls).toEqual([]);
    } finally {
      await other.close();
    }
  });

  it('never sends a request that still waits for a token when the run is over', async () => {
    const { openCodeGate, createCallPolicy, mcpMethods, ApiClient, SecretMask } = modules;
    const client = new ApiClient({ defaultHeaders: {} });
    const buildRequest = client.buildRequest.bind(client);
    const waiting = Promise.withResolvers<undefined>();
    const token = Promise.withResolvers<undefined>();
    client.buildRequest = async (options): Promise<object> => {
      waiting.resolve(undefined);
      await token.promise;
      return buildRequest(options);
    };
    const policy = createCallPolicy(mcpMethods, {});
    const slow = await openCodeGate({ client, policy, mask: new SecretMask() });
    const answer = send('DELETE', '/pets/1', { to: slow }).catch(() => 'cut off');
    await waiting.promise;
    await slow.close();
    token.resolve(undefined);

    expect(await answer).toBe('cut off');
    // Long enough for the request to arrive, had it been sent.
    await delay(300);
    expect(petstore.calls).toEqual([]);
  });

  it('refuses TRACE, whose answer would repeat the credential', async () => {
    expect((await send('TRACE', '/pets')).status).toBe(403);
    expect(petstore.calls).toEqual([]);
  });

  it('sends a body on as a body, so that no second request hides in it', async () => {
    const hidden = 'POST /v1/vaults/rotate HTTP/1.1\r\nHost: x\r\nContent-Length: 0\r\n\r\n';
    const headers = { 'Transfer-Encoding': 'chunked' };
    await send('GET', '/pets', { headers, body: hidden });
    await send('DELETE', '/pets/1', { headers, body: hidden });
    await send('GET', '/pets', { headers: { 'Content-Length': hidden.length }, body: hidden });

    expect(petstore.calls.map(({ method, url }) => `${method} ${url}`)).toEqual([
      'GET /v1/pets',
      'DELETE /v1/pets/1',
      'GET /v1/pets',
    ]);
    expect(petstore.calls.map(({ body }) => body.toString())).toEqual([hidden, hidden, hidden]);
  });

  it('follows no redirect itself, leads one inside the API back here, and refuses any other', async () => {
    const redirectTo = (location: string): void => {
      petstore.answer = (response): void => {
        response.writeHead(302, { location }).end();
      };
    };
    redirectTo('/v1/pets/2?a=b');
    const inside = await send('GET', '/pets/1');
    expect(inside.status).toBe(302);
    expect(inside.headers.location).toBe(`${gate.url}/pets/2?a=b`);

    for (const location of [
      'https://files.example/signed?key=1',
      '//evil.example/v1/',
      '/v2/pets',
    ]) {
      redirectTo(location);
      const outside = await send('GET', '/pets/1');
      expect(outside.status).toBe(502);
      expect(outside.headers.location).toBeUndefined();
      expect(outside.body).toMatch(/redirect to/u);
      expect(outside.body).not.toContain('key=1');
    }
    expect(petstore.calls).toHaveLength(4);
  });

  it('hides the credential in an answer that repeats it, wherever its chunks are cut', async () => {
    petstore.answer = (response): void => {
      response.writeHead(400, { 'x-echo': `Bearer ${apiKey}`, 'set-cookie': 'session=abc' });
      response.write(`{"message":"bad key ${apiKey.slice(0, 7)}`);
      setTimeout(() => response.end(`${apiKey.slice(7)}, and ${apiKey}"}`), 50);
    };
    const { status, headers, body } = await send('GET', '/pets');

    expect(status).toBe(400);
    expect(body).toBe(
      `{"message":"bad key ${'*'.repeat(apiKey.length)}, and ${'*'.repeat(apiKey.length)}"}`,
    );
    expect(headers['x-echo']).not.toContain(apiKey);
    expect(headers).not.toHaveProperty('set-cookie');
    // Compressed, the credential would pass unseen.
    expect(petstore.calls[0]?.headers['accept-encoding']).toBe('identity');
  });

  describeTimeLimit();
  describeCompressedAnswers();

  it('streams a server-sent response through', async () => {
    let finish = (): void => undefined;
    petstore.answer = (response): void => {
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.write('data: {"step":1}\n\n');
      finish = (): void => void response.end('data: {"step":2}\n\n');
    };
    const response = await fetch(`${gate.url}/pets/1/events`);
    const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();

    expect(response.headers.get('content-type')).toBe('text/event-stream');
    // The first event is here while the API has not sent the second.
    expect((await reader?.read())?.value).toBe('data: {"step":1}\n\n');
    finish();
    expect((await reader?.read())?.value).toBe('data: {"step":2}\n\n');
    expect((await reader?.read())?.done).toBe(true);
  });

  it('passes a binary upload through', async () => {
    const photo = Buffer.from(Array.from({ length: 300_000 }, (_, index) => index % 256));
    const { status } = await send('PUT', '/pets/1/photo', {
      headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': photo.length },
      body: photo,
    });

    expect(status).toBe(200);
    expect(petstore.calls[0]?.body.equals(photo)).toBe(true);
    expect(petstore.calls[0]?.headers).toMatchObject({
      'content-type': 'application/octet-stream',
      'content-length': String(photo.length),
    });
  });

  it('closes with the call, and ends what is still running', async () => {
    let isBrokenOff = false;
    petstore.answer = (response): void => {
      response.on('close', () => (isBrokenOff = true));
      response.writeHead(200);
      response.write('waiting');
    };
    const response = await fetch(`${gate.url}/pets`);
    await gate.close();

    await expect(response.text()).rejects.toThrow();
    await vi.waitFor(() => {
      expect(isBrokenOff).toBe(true);
    });
    await expect(fetch(`${gate.url}/pets`)).rejects.toThrow();
  });

  it('says that the API does not answer, without a credential', async () => {
    vi.stubEnv('PETSTORE_BASE_URL', 'http://127.0.0.1:1/v1');
    const lost = await openGate();
    try {
      const { status, body } = await send('GET', '/pets', { to: lost });

      expect(status).toBe(502);
      expect(body).toMatch(/did not answer \(ECONNREFUSED\)/u);
      expect(body).not.toContain(apiKey);
    } finally {
      await lost.close();
    }
  });
});
