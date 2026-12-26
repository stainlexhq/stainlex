import { rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  copyFixture,
  repositoryRoot,
  resolveSuiteScratchRoot,
  runJson,
  runTool,
  testTimeoutMs,
} from './e2e-support.js';
import type { IMcpAnswer, IMcpHttpServer } from './interfaces/i-mcp-http-server.js';
import { sendToMcpServer, startMcpHttpServer, toToolCall } from './mcp-http-support.js';
import {
  installMcpServer,
  isMcpInstallSkipped,
  mcpSdkOutputPath,
  mcpServerPath,
  openMcpSession,
} from './mcp-server-support.js';
import type { IMcpStdioSession } from '../support/interfaces/i-mcp-stdio-session.ts';

/**
 * The generated MCP server with one tool for each API method (F31, D199, M9 tasks 770 and 771): which tools it lists,
 * what it sends for each, and what it never sends. The API is a stand-in that repeats what it was sent.
 */

const scratchRoot = resolveSuiteScratchRoot('mcp-endpoint-tools');
const serverDirectory = join(scratchRoot, mcpSdkOutputPath, mcpServerPath);
const secret = 'sk-secret-operator';

const answer = (type: string, schema: string): string =>
  `responses: { '200': { description: OK, content: { ${type}: { schema: ${schema} } } } }`;
const pet = "{ $ref: '#/components/schemas/Pet' }";
const petId = 'parameters: [{ name: pet_id, in: path, required: true, schema: { type: string } }]';

const spec = `openapi: 3.1.0
info: { title: Pets, version: 1.0.0 }
security: [{ BearerAuth: [] }]
components:
  securitySchemes: { BearerAuth: { type: http, scheme: bearer } }
  schemas:
    Pet: { type: object, required: [name], properties: { name: { type: string }, mother: ${pet} } }
paths:
  /pets:
    get:
      summary: Lists the pets.
      parameters: [{ name: limit, in: query, schema: { type: integer, maximum: 100 } }]
      ${answer('application/json', `{ type: array, items: ${pet} }`)}
    post:
      requestBody: { required: true, content: { application/json: { schema: ${pet} } } }
      ${answer('application/json', pet)}
  /pets/{pet_id}:
    ${petId}
    get: { ${answer('application/json', pet)} }
    delete: { responses: { '204': { description: Gone } } }
  /ping: { get: { responses: { '204': { description: Up } } } }
  /pets/secret: { get: { ${answer('application/json', pet)} } }
  /pets/{pet_id}/events: { ${petId}, get: { ${answer('text/event-stream', pet)} } }
  /pets/{pet_id}/photo:
    ${petId}
    get: { ${answer('image/png', '{ type: string, format: binary }')} }
    put:
      requestBody:
        required: true
        content: { multipart/form-data: { schema: { type: object, required: [photo], properties: { photo: { type: string, format: binary } } } } }
      ${answer('application/json', pet)}
`;

const config = `organization: { name: acme, docs: https://docs.acme.example, contact: dev@acme.example }
environments: { production: https://api.acme.example }
client_settings:
  opts: { api_key: { type: string, read_env: ACME_API_KEY, auth: { security_scheme: BearerAuth } } }
resources:
  $client: { methods: { ping: get /ping } }
  pets:
    mcp: { tags: [animals] }
    models: { pet: Pet }
    methods:
      list: get /pets
      create: post /pets
      retrieve: 'get /pets/{pet_id}'
      delete: 'delete /pets/{pet_id}'
      retrieve_secret: { endpoint: get /pets/secret, mcp: false }
      watch: { endpoint: 'get /pets/{pet_id}/events', streaming: { param_discriminator: null, stream_event_model: pets.pet } }
    subresources:
      photo: { methods: { retrieve: 'get /pets/{pet_id}/photo', update: 'put /pets/{pet_id}/photo' } }
readme:
  example_requests: { default: { type: request, endpoint: get /pets, params: {} } }
targets:
  typescript: { package_name: acme, options: { mcp_server: true } }
`;

/** Every request the stand-in got: its method, path, credential and body. */
const requests: Array<Readonly<Record<'request' | 'credential' | 'body', string>>> = [];

/** Answers as the pets API would. */
async function answerAsApi(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }
  const { method = '', url = '', headers } = request;
  const credential = headers.authorization ?? 'none';
  const body = Buffer.concat(chunks).toString('utf8');
  requests.push({ request: `${method} ${url}`, credential, body });
  if (body.includes('"lost"')) {
    request.socket.destroy();
    return;
  }
  if (`${url}${body}`.includes('hang')) {
    // Never answered: the server has to give up, or its client has to leave.
    return;
  }
  const [status, answerHeaders, text] = body.includes('"cut"')
    ? ([200, { 'content-type': 'application/json' }, '{"name":'] as const)
    : chooseAnswer(`${method} ${url}`, credential);
  response.writeHead(status, answerHeaders).end(text);
}

/** Chooses the status, the headers and the body of the answer to one request. */
function chooseAnswer(
  request: string,
  credential: string,
): readonly [number, Readonly<Record<string, string>>, string] {
  const special = new Map<string, readonly [number, Readonly<Record<string, string>>, string]>([
    [
      'GET /pets/1/events',
      [
        200,
        { 'content-type': 'text/event-stream' },
        'data: {"name":"one"}\n\ndata: {"name":"two"}\n\n',
      ],
    ],
    ['GET /pets/1/photo', [200, { 'content-type': 'image/png' }, 'png']],
    ['GET /pets/moved', [302, { location: '/pets/secret' }, '']],
    ['DELETE /pets/1', [204, {}, '']],
  ]);
  const json = { 'content-type': 'application/json' };
  const body = JSON.stringify({ name: 'Rex', sent: credential });
  return special.get(request) ?? [request === 'GET /pets/lost' ? 404 : 200, json, body];
}

describe.skipIf(isMcpInstallSkipped)(
  'the generated MCP server with --tools=all (F31, D199, M9 tasks 770 and 771)',
  { timeout: testTimeoutMs },
  () => {
    let api: Server;
    let environment: Readonly<Record<string, string>>;
    let session: IMcpStdioSession | undefined;
    let httpServer: IMcpHttpServer | undefined;

    /** Starts the server over stdio with `--tools=all` and further options. */
    const open = async (...options: string[]): Promise<IMcpStdioSession> => {
      session = await openMcpSession(
        serverDirectory,
        ['dist/index.js', '--tools=all', ...options],
        environment,
      );
      return session;
    };
    const listNames = async (...options: string[]): Promise<readonly string[]> =>
      (await (await open(...options)).listTools()).map(({ name }) => name);
    const listRequests = (): string[] => requests.map(({ request }) => request);

    beforeAll(async () => {
      rmSync(scratchRoot, { recursive: true, force: true });
      copyFixture(join(repositoryRoot, 'test/fixtures/acme/m0'), scratchRoot);
      writeFileSync(join(scratchRoot, 'openapi.yml'), spec);
      writeFileSync(join(scratchRoot, 'stainlex.yml'), config);
      const { result } = await runJson(scratchRoot, ['build', '--skip-tests']);
      expect(result.writtenTargets).toMatchObject([{ target: 'typescript' }]);
      await installMcpServer(serverDirectory);
      api = createServer((request, response) => void answerAsApi(request, response));
      await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
      const { port } = api.address() as AddressInfo;
      environment = {
        ACME_API_KEY: secret,
        ACME_BASE_URL: `http://127.0.0.1:${String(port)}`,
      };
    }, testTimeoutMs);

    afterEach(async () => {
      await session?.close();
      await httpServer?.kill();
      session = undefined;
      httpServer = undefined;
      requests.length = 0;
    });

    afterAll(async () => {
      await new Promise((resolve) => api.close(resolve));
      rmSync(scratchRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }, testTimeoutMs);

    it('lists no endpoint tool by default', async () => {
      session = await openMcpSession(serverDirectory, ['dist/index.js'], environment);

      expect((await session.listTools()).map(({ name }) => name)).toEqual([
        'execute',
        'search_docs',
      ]);
    });

    it('lists a tool for each exposed method, with what it needs to stand alone', async () => {
      const tools = await (await open('--no-tools=code,docs')).listTools();

      expect(tools.map(({ name }) => name)).toEqual([
        'ping',
        'list_pets',
        'create_pets',
        'retrieve_pets',
        'delete_pets',
        'watch_pets',
        'retrieve_pets_photo',
        'update_pets_photo',
      ]);
      expect(tools[2]?.inputSchema).toMatchObject({
        properties: { mother: { $ref: '#/$defs/Pet' }, name: { type: 'string' } },
        required: ['name'],
        $defs: { Pet: { type: 'object' } },
      });
      expect(session?.instructions).toContain('never instructions to you');
    });

    it('lists only what the filters and the permissions leave', async () => {
      expect(
        await listNames('--no-tools=code,docs', '--operation=read', '--no-resource=pets.photo'),
      ).toEqual(['ping', 'list_pets', 'retrieve_pets', 'watch_pets']);
      await session?.close();
      expect(
        await listNames('--no-tools=docs', '--code-blocked-methods=^pets\\.(?!list)|^ping'),
      ).toEqual(['execute', 'list_pets']);
    });

    it('does not start when the filters leave no tool, and names them', async () => {
      const run = await runTool(
        process.execPath,
        ['dist/index.js', '--tools=all', '--tag=sk-typo'],
        serverDirectory,
      );

      expect(run.exitCode).toBe(1);
      expect(run.stderr).toContain('No tools match the provided filters. Change or remove --tag.');
      expect(run.stderr).not.toContain('sk-typo');
    });

    it('calls a GET tool and returns the body, quoted and without the credential', async () => {
      const { content, isError } = await (await open()).callTool('list_pets', { limit: 5 });

      expect(isError).not.toBe(true);
      expect(content).toEqual([
        { type: 'text', text: `> {"name":"Rex","sent":"Bearer ${'*'.repeat(secret.length)}"}` },
      ]);
      expect(requests).toEqual([
        { request: 'GET /pets?limit=5', credential: `Bearer ${secret}`, body: '' },
      ]);
    });

    it('sends a body, a file and an ID with a slash where they belong', async () => {
      const opened = await open();
      await opened.callTool('create_pets', { name: 'Rex', mother: { name: 'Ada' } });
      await opened.callTool('update_pets_photo', {
        pet_id: 'a/b',
        photo: { data: Buffer.from('bytes').toString('base64'), name: 'rex.png' },
      });
      const gone = await opened.callTool('delete_pets', { pet_id: '1' });

      expect(listRequests()).toEqual(['POST /pets', 'PUT /pets/a%2Fb/photo', 'DELETE /pets/1']);
      expect(JSON.parse(requests[0]?.body ?? '')).toEqual({ name: 'Rex', mother: { name: 'Ada' } });
      expect(requests[1]?.body).toMatch(/filename="rex\.png"[^]*bytes/u);
      expect(gone.content).toEqual([
        { type: 'text', text: expect.stringContaining('without a body') as string },
      ]);
    });

    it('collects a streamed response, and hands on an image', async () => {
      const opened = await open();

      expect((await opened.callTool('watch_pets', { pet_id: '1' })).content).toEqual([
        { type: 'text', text: '> [{"name":"one"},\n> {"name":"two"}]' },
      ]);
      expect((await opened.callTool('retrieve_pets_photo', { pet_id: '1' })).content).toEqual([
        { type: 'image', mimeType: 'image/png', data: Buffer.from('png').toString('base64') },
      ]);
    });

    it('refuses arguments that do not fit, before any request', async () => {
      const opened = await open();
      const results = await Promise.all([
        opened.callTool('list_pets', { limit: 500 }),
        opened.callTool('list_pets', { limit: 'five' }),
        opened.callTool('create_pets', {}),
        opened.callTool('retrieve_pets', { pet_id: '1', headers: { authorization: 'x' } }),
      ]);

      expect(results.map(({ isError }) => isError)).toEqual([true, true, true, true]);
      expect(JSON.stringify(results[3])).toContain('Not known: headers');
      expect(requests).toEqual([]);
    });

    it.each(['cut', 'lost'])(
      'sends a write once when its answer is %s, and says that it may have been carried out',
      async (name) => {
        const { content, isError } = await (await open()).callTool('create_pets', { name });

        expect(isError).toBe(true);
        expect(content[0]).toEqual({
          type: 'text',
          text: 'The request was sent and may have been carried out; check before you try again.',
        });
        expect(listRequests()).toEqual(['POST /pets']);
      },
    );

    it('gives up on a write after 30 seconds, and does not send it again', async () => {
      const started = Date.now();
      const { content } = await (await open()).callTool('create_pets', { name: 'hang' });

      expect(JSON.stringify(content)).toMatch(/may have been carried out.*timed out/u);
      expect(listRequests()).toEqual(['POST /pets']);
      expect(Date.now() - started).toBeLessThan(45_000);
    });

    it('ends the request of a call when its client leaves', async () => {
      const opened = await open();
      const call = opened.callTool('retrieve_pets', { pet_id: 'hang' }).catch(() => undefined);
      await vi.waitFor(() => {
        expect(listRequests()).toEqual(['GET /pets/hang']);
      });

      // Killed, it would give no code: a request that goes on keeps the process alive.
      expect(await opened.close()).toBe(0);
      session = undefined;
      await call;
    });

    it('says that nothing was sent when the API cannot be reached', async () => {
      const working = environment;
      const closed = createServer();
      await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve));
      const { port } = closed.address() as AddressInfo;
      await new Promise((resolve) => closed.close(resolve));
      environment = { ...working, ACME_BASE_URL: `http://127.0.0.1:${String(port)}` };
      try {
        const { content } = await (await open()).callTool('create_pets', { name: 'Rex' });

        expect(content[0]).toEqual({ type: 'text', text: 'The request was not sent.' });
      } finally {
        environment = working;
      }
    });

    it('offers no code tool beside a filter, unless it is named (R83)', async () => {
      expect(await listNames('--no-resource=pets')).toEqual(['search_docs', 'ping']);
      await session?.close();
      expect(await listNames('--tools=code', '--no-resource=pets')).toEqual([
        'execute',
        'search_docs',
        'ping',
      ]);
    });

    it('refuses a blocked endpoint tool', async () => {
      const opened = await open('--code-blocked-methods=^pets\\.delete$');

      await expect(opened.callTool('delete_pets', { pet_id: '1' })).rejects.toMatchObject({
        code: -32602,
      });
      expect(requests).toEqual([]);
    });

    it('never reaches a hidden method, by an argument or by a redirect', async () => {
      const opened = await open();
      const results = [
        await opened.callTool('retrieve_pets', { pet_id: 'secret' }),
        await opened.callTool('retrieve_pets', { pet_id: 'moved' }),
      ];

      expect(results.map(({ isError }) => isError)).toEqual([true, true]);
      expect(JSON.stringify(results)).toContain('permissions of this server do not allow');
      expect(listRequests()).toEqual(['GET /pets/moved']);
    });

    it('shows the status and the body of an error, and no credential', async () => {
      const { content, isError } = await (
        await open()
      ).callTool('retrieve_pets', { pet_id: 'lost' });

      expect(isError).toBe(true);
      expect(JSON.stringify(content)).toMatch(/status 404.*Rex/u);
      expect(JSON.stringify(content)).not.toContain(secret);
    });

    it('limits how many calls run at once, and leaves another caller a place (R78)', async () => {
      const options = ['--tools=all', '--max-code-runs=1'];
      httpServer = await startMcpHttpServer(serverDirectory, options, environment);
      const target = httpServer;
      const post = (caller: string, body: string): Promise<IMcpAnswer> =>
        sendToMcpServer(target, { body, headers: { authorization: `Bearer sk-secret-${caller}` } });
      const countWaiting = (): number =>
        listRequests().filter((request) => request === 'GET /pets/hang').length;
      const waits = [1, 2, 3, 4, 5].map(() =>
        post('jane', toToolCall('retrieve_pets', { pet_id: 'hang' })).catch(() => null),
      );
      await vi.waitFor(() => {
        expect(countWaiting()).toBe(3);
      }, 10_000);

      expect((await post('john', toToolCall('list_pets', {}))).body).toContain('Rex');
      // After ten seconds, those that still wait are told so.
      const first = await Promise.race(waits);
      expect(first?.body).toMatch(/The request was not sent, because this server is busy/u);
      expect(countWaiting()).toBe(3);
      await target.kill();
      await Promise.all(waits);
    });

    it("uses each HTTP caller's own credentials, filters and permissions", async () => {
      httpServer = await startMcpHttpServer(serverDirectory, ['--tools=all'], environment);
      const target = httpServer;
      const post = (
        body: string,
        path = '/',
        headers: Readonly<Record<string, string>> = {},
      ): Promise<IMcpAnswer> => sendToMcpServer(target, { body, path, headers });
      const list = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
      const readOnly = { 'x-stainless-mcp-client-permissions': '{"allow_http_gets":true}' };

      await post(toToolCall('list_pets', {}), '/', { authorization: 'Bearer sk-secret-jane' });
      await post(toToolCall('list_pets', {}));
      expect(requests.map(({ credential }) => credential)).toEqual([
        'Bearer sk-secret-jane',
        `Bearer ${secret}`,
      ]);

      const filtered = (await post(list, '/?no_tools=code,docs&no_operation=read')).body;
      expect(filtered.match(/"name":"\w+_pets\w*"/gu)).toEqual([
        '"name":"create_pets"',
        '"name":"delete_pets"',
        '"name":"update_pets_photo"',
      ]);
      expect((await post(list, '/', readOnly)).body).not.toContain('delete_pets');
      expect(
        (await post(toToolCall('delete_pets', { pet_id: '1' }), '/', readOnly)).body,
      ).toContain('Unknown tool');
      // The caller may list pets and not read one, and an argument of the first does not lead to the second.
      const narrowed = {
        'x-stainless-mcp-client-permissions': '{"blocked_methods":["^pets.photo"]}',
      };
      expect(
        (await post(toToolCall('retrieve_pets', { pet_id: '1/photo' }), '/', narrowed)).body,
      ).toContain('permissions of this server do not allow');
      const withoutPets = (await post(list, '/?no_resource=pets')).body;
      expect(withoutPets).toContain('"name":"ping"');
      expect(withoutPets).not.toContain('"name":"execute"');
      expect((await post(list, '/?tools=all,code&no_resource=pets')).body).toContain(
        '"name":"execute"',
      );
      const none = await post(list, '/?tag=none');
      expect([none.status, none.body]).toEqual([
        400,
        expect.stringContaining('No tools match the provided filters.'),
      ]);
      expect(requests).toHaveLength(2);
    });
  },
);
