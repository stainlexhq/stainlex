import { execFile } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IOutputFile } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { requireGoModuleCache } from '../../../../../tools/seed-go-modules.mjs';
import { buildFixtureModel } from '../../test/fixture-model.js';
import { runGoOffline } from '../../test/go-process.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import { createGoModule } from '../go.module.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const execFileText = promisify(execFile);
const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };

/** The config's `idempotency` block, which gives the SDK an idempotency header. */
const idempotencyConfigBlock = '  idempotency:\n    header: Idempotency-Key\n';

/** A spec whose create method takes a path argument and a body with a model-typed field. */
const gadgetsSpec = `openapi: 3.0.3
info: { title: Gadgets API, version: 1.0.0 }
paths:
  /gadgets:
    get:
      operationId: listGadgets
      responses:
        '200':
          description: The gadgets.
          content:
            application/json:
              schema: { type: array, items: { $ref: '#/components/schemas/Gadget' } }
  /shelves/{shelf_id}/gadgets:
    post:
      operationId: createGadget
      parameters:
        - { name: shelf_id, in: path, required: true, schema: { type: string } }
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [name]
              properties:
                name: { type: string }
                count: { type: integer }
                spec: { $ref: '#/components/schemas/GadgetSpec' }
      responses:
        '200':
          description: The gadget.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Gadget' }
components:
  schemas:
    Gadget:
      type: object
      required: [id]
      properties:
        id: { type: string }
    GadgetSpec:
      type: object
      properties:
        label: { type: string }
  securitySchemes:
    BearerAuth: { type: http, scheme: bearer }
security:
  - BearerAuth: []
`;

/**
 * The gadgets config on one surface.
 *
 * @param surface - the surface the config selects.
 * @param idempotencyBlock - the config's `idempotency` block, or none.
 * @returns the config.
 */
function buildGadgetsConfig(surface: GoSurface, idempotencyBlock = ''): string {
  const surfaceOption = surface === GoSurface.v2 ? ', enable_v2: true' : '';
  return `organization: { name: gadgetco }
environments:
  production: https://api.gadgets.conformance.invalid
client_settings:
  opts:
    api_key: { type: string, read_env: GADGETCO_API_KEY, auth: { security_scheme: BearerAuth } }
${idempotencyBlock}resources:
  gadgets:
    models: { gadget: Gadget, gadget_spec: GadgetSpec }
    methods:
      list: get /gadgets
      create: post /shelves/{shelf_id}/gadgets
targets:
  go: { package_name: gadgetco, options: { go_module_path_override: example.invalid/gadgetco-go${surfaceOption} } }
`;
}

/**
 * A `text/event-stream` response with no `streaming` block, which the v2 writer streams as
 * `LogsStreaming` (task 639, GH1; H:instance.go:129@8dd4897) though the SDK model does not.
 */
const logsSpec = `openapi: 3.0.3
info: { title: Hosts API, version: 1.0.0 }
paths:
  /instances/{id}/logs:
    get:
      operationId: getInstanceLogs
      parameters:
        - { name: id, in: path, required: true, schema: { type: string } }
      responses:
        '200':
          description: Log stream (SSE)
          content:
            text/event-stream:
              schema: { type: string }
`;

/** The logs config on v2, with no `streaming` block. */
const logsConfig = `organization: { name: hostco }
environments:
  production: https://api.hosts.conformance.invalid
resources:
  instances:
    methods:
      logs: get /instances/{id}/logs
targets:
  go: { package_name: hostco, options: { go_module_path_override: example.invalid/hostco-go, enable_v2: true } }
`;

/** The scripted server's bodies by `<METHOD> <path>`; any other target is answered `{"id":"g3"}`. */
const scriptedBodies = new Map([
  ['GET /gadgets', '[{"id":"g1"},{"id":"g2"}]'],
  ['GET /accounts', '{"data":[{"id":"a1"},{"id":"a2"}],"next_cursor":"a2","has_more":true}'],
  ['GET /accounts?after=a2', '{"data":[{"id":"a3"}],"next_cursor":"","has_more":false}'],
  ['GET /instances/i1/logs', 'data: "line 1"\n\ndata: "line 2"\n\n'],
]);

/** The shared pagination conformance fixture, whose `accounts.list` (`cursor_page`) Go writes on v2. */
const paginationFixtureDirectory = join(repositoryRoot, 'packages/conformance/fixtures/pagination');

/**
 * Narrows the pagination fixture's config to what the Go writer writes of it, `cursor_page` and
 * `accounts.list`, with a v2 Go target; every other scheme and resource is refused (task 452), and
 * the pipeline would not build a fixture with a refused shape.
 *
 * @param config - the fixture's `stainless.yml`.
 * @returns the narrowed config.
 */
function selectWrittenPagination(config: string): string {
  const slice = (from: string, to: string): string =>
    config.slice(config.indexOf(from), config.indexOf(to));
  return [
    slice('organization:', 'pagination:'),
    'pagination:\n',
    slice('  - name: cursor_page', '  - name: link_page'),
    'resources:\n',
    slice('  accounts:', '  transfers:'),
    'targets:\n  go: { package_name: acme, options: { go_module_path_override: example.invalid/pagination-go, enable_v2: true } }\n',
  ].join('');
}

/** One request the scripted server received. */
interface IReceivedRequest {
  /** `<METHOD> <path>`. */
  target: string;
  /** Its authorization header. */
  authorization: string;
  /** Its idempotency header, or none. */
  idempotencyKey: string;
  /** Its body, as sent. */
  body: string;
}

/**
 * Writes files under a directory.
 *
 * @param directory - the root.
 * @param files - the files.
 */
function writeTree(directory: string, files: readonly IOutputFile[]): void {
  for (const file of files) {
    mkdirSync(dirname(join(directory, file.path)), { recursive: true });
    writeFileSync(join(directory, file.path), file.content);
  }
}

describe('the generated Go conformance driver compiles and runs on both surfaces (M5 task 461)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter, goConformanceDriver } = createGoModule(modelNamingService);
  const received: IReceivedRequest[] = [];
  let root: string;
  let server: Server;
  let serverOrigin: string;

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-driver-run-'));
    server = createServer((request: IncomingMessage, response: ServerResponse) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        const target = `${request.method ?? ''} ${request.url ?? ''}`;
        received.push({
          target,
          authorization: request.headers.authorization ?? '',
          idempotencyKey: request.headers['idempotency-key']?.toString() ?? '',
          body: Buffer.concat(chunks).toString('utf8'),
        });
        response.setHeader('content-type', 'application/json');
        response.end(scriptedBodies.get(target) ?? '{"id":"g3"}');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    serverOrigin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(root, { recursive: true, force: true });
  });

  /**
   * Writes the gadgets SDK and its driver on one surface, and compiles the driver.
   *
   * @param surface - the surface.
   * @param idempotencyBlock - the config's `idempotency` block, or none.
   * @returns the fixture root.
   */
  async function buildDriver(surface: GoSurface, idempotencyBlock = ''): Promise<string> {
    const name = `fixture-${surface}${idempotencyBlock === '' ? '' : '-idempotency'}`;
    const fixtureDirectory = join(root, name);
    mkdirSync(fixtureDirectory, { recursive: true });
    writeFileSync(join(fixtureDirectory, 'openapi.yml'), gadgetsSpec);
    writeFileSync(
      join(fixtureDirectory, 'stainless.yml'),
      buildGadgetsConfig(surface, idempotencyBlock),
    );
    return buildFixtureDriver(fixtureDirectory, name);
  }

  /**
   * Writes a fixture's SDK and its driver, and compiles the driver as its prepare command does.
   *
   * @param fixtureDirectory - the fixture, holding `openapi.yml` and `stainless.yml`.
   * @param name - the folder the SDK and driver are written to, under the scratch root.
   * @returns the fixture root.
   */
  async function buildFixtureDriver(fixtureDirectory: string, name: string): Promise<string> {
    const model = await buildFixtureModel(fixtureDirectory, ['go']);
    const directory = join(root, name);
    writeTree(
      join(directory, goConformanceDriver.sdkDirectoryName),
      await goWriter.write(model, context),
    );
    writeTree(directory, goConformanceDriver.files(model));
    for (const { args, env = [] } of goConformanceDriver.prepareCommands()) {
      await runGoOffline(
        directory,
        args,
        Object.fromEntries(env.map(({ name, value }) => [name, value])),
      );
    }
    return directory;
  }

  /**
   * Runs the built driver on one input.
   *
   * @param directory - the fixture root.
   * @param input - the driver input.
   * @returns the report.
   */
  async function runDriver(directory: string, input: object): Promise<Record<string, unknown>> {
    const inputPath = join(directory, 'input.json');
    const reportPath = join(directory, 'report.json');
    writeFileSync(inputPath, JSON.stringify(input));
    const { command, args } = goConformanceDriver.runCommand(directory);
    await execFileText(command, [...args, inputPath, reportPath]);
    return JSON.parse(readFileSync(reportPath, 'utf8')) as Record<string, unknown>;
  }

  it.each([GoSurface.v1, GoSurface.v2])(
    'on %s, sends the path argument and the body with its model field, reports each model raw, and runs a verb call',
    { timeout: goColdBuildTimeoutMs },
    async (surface) => {
      requireGoModuleCache(repositoryRoot);
      const directory = await buildDriver(surface);
      received.length = 0;

      const report = await runDriver(directory, {
        serverOrigin,
        fixtureHostSuffix: '.conformance.invalid',
        clientOptions: { api_key: 'k1' },
        calls: [
          {
            target: 'gadgets.create',
            args: { shelf_id: 's1', name: 'n', count: 2, spec: { label: 'l' } },
            mode: 'await',
          },
          { target: 'gadgets.list', mode: 'withResponse' },
          { target: 'gadgets.missing', mode: 'await' },
          {
            target: 'post',
            args: { path: '/raw', body: { a: 1 }, query: { q: 'v' } },
            mode: 'await',
          },
        ],
      });

      expect(report).toMatchObject({
        faults: [],
        refusedOrigins: [],
        requestedOrigins: ['https://api.gadgets.conformance.invalid'],
        outcomes: [
          { result: { id: 'g3' } },
          {
            result: [{ id: 'g1' }, { id: 'g2' }],
            response: { status: 200, headers: { 'content-type': 'application/json' } },
          },
          { missing: true },
          { result: { id: 'g3' } },
        ],
      });
      expect(received.map(({ target, authorization }) => ({ target, authorization }))).toEqual([
        { target: 'POST /shelves/s1/gadgets', authorization: 'Bearer k1' },
        { target: 'GET /gadgets', authorization: 'Bearer k1' },
        { target: 'POST /raw?q=v', authorization: 'Bearer k1' },
      ]);
      expect(received[2]?.body).toBe('{"a":1}');
      expect(JSON.parse(received[0]?.body ?? '')).toEqual({
        name: 'n',
        count: 2,
        spec: { label: 'l' },
      });
    },
  );

  it(
    'on v2, walks the pagination fixture pages with GetNextPage and every item with ListAutoPaging',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const fixtureDirectory = join(root, 'fixture-pagination');
      cpSync(paginationFixtureDirectory, fixtureDirectory, { recursive: true });
      writeFileSync(
        join(fixtureDirectory, 'stainless.yml'),
        selectWrittenPagination(readFileSync(join(fixtureDirectory, 'stainless.yml'), 'utf8')),
      );
      const directory = await buildFixtureDriver(fixtureDirectory, 'pagination');
      received.length = 0;

      const report = await runDriver(directory, {
        serverOrigin,
        fixtureHostSuffix: '.conformance.invalid',
        clientOptions: {},
        calls: [
          { target: 'accounts.list', mode: 'pages' },
          { target: 'accounts.list', mode: 'iterateAll' },
          { target: 'accounts.list', mode: 'await' },
        ],
      });

      expect(report).toMatchObject({
        faults: [],
        outcomes: [
          { result: [[{ id: 'a1' }, { id: 'a2' }], [{ id: 'a3' }]] },
          { result: [{ id: 'a1' }, { id: 'a2' }, { id: 'a3' }] },
          { result: { data: [{ id: 'a1' }, { id: 'a2' }], next_cursor: 'a2', has_more: true } },
        ],
      });
      expect(received.map(({ target }) => target)).toEqual([
        'GET /accounts',
        'GET /accounts?after=a2',
        'GET /accounts',
        'GET /accounts?after=a2',
        'GET /accounts',
      ]);
    },
  );

  it.each([GoSurface.v1, GoSurface.v2])(
    'on %s, sends the idempotency_key request option as the declared idempotency header, and keeps it for a call that sets none',
    { timeout: goColdBuildTimeoutMs },
    async (surface) => {
      requireGoModuleCache(repositoryRoot);
      const directory = await buildDriver(surface, idempotencyConfigBlock);
      received.length = 0;

      const report = await runDriver(directory, {
        serverOrigin,
        fixtureHostSuffix: '.conformance.invalid',
        clientOptions: { api_key: 'k1' },
        calls: [
          {
            target: 'gadgets.create',
            args: { shelf_id: 's1', name: 'n' },
            requestOptions: { idempotency_key: 'caller-key' },
            mode: 'await',
          },
          { target: 'gadgets.create', args: { shelf_id: 's1', name: 'n' }, mode: 'await' },
          { target: 'gadgets.list', requestOptions: { idempotency_key: 'on-get' }, mode: 'await' },
        ],
      });

      expect(report).toMatchObject({ faults: [] });
      expect(received.map(({ idempotencyKey }) => idempotencyKey)).toEqual([
        'caller-key',
        expect.stringMatching(/^stainless-go-retry-/),
        'on-get',
      ]);
    },
  );

  it(
    'faults an unknown client option and consumeStream on a method that does not stream, naming each, and drops log_level',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const directory = await buildDriver(GoSurface.v2);

      const report = await runDriver(directory, {
        serverOrigin,
        fixtureHostSuffix: '.conformance.invalid',
        clientOptions: { api_key: 'k1', log_level: 'debug', proxy_url: 'http://proxy.invalid' },
        calls: [
          { target: 'gadgets.list', args: { limit: 1 }, mode: 'await' },
          { target: 'gadgets.list', mode: 'consumeStream' },
          { target: 'gadgets.list', requestOptions: { idempotency_key: 'k' }, mode: 'await' },
        ],
      });

      expect(report).toMatchObject({
        faults: [
          'unknown client option proxy_url',
          'call 0: unknown argument limit',
          'call 1: the Go driver does not run the consumeStream mode on gadgets.list, whose call does not stream',
          'call 2: unknown request option idempotency_key',
        ],
        logs: [],
      });
    },
  );
  it(
    'on v2, streams an event-stream response with no streaming block as the written SDK does (task 639)',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const fixtureDirectory = join(root, 'fixture-logs');
      mkdirSync(fixtureDirectory, { recursive: true });
      writeFileSync(join(fixtureDirectory, 'openapi.yml'), logsSpec);
      writeFileSync(join(fixtureDirectory, 'stainless.yml'), logsConfig);
      const directory = await buildFixtureDriver(fixtureDirectory, 'logs');
      received.length = 0;

      const report = await runDriver(directory, {
        serverOrigin,
        fixtureHostSuffix: '.conformance.invalid',
        clientOptions: {},
        calls: [
          { target: 'instances.logs', args: { id: 'i1' }, mode: 'consumeStream' },
          { target: 'instances.logs', args: { id: 'i1' }, mode: 'await' },
        ],
      });

      expect(readFileSync(join(directory, 'sdk-go/instance.go'), 'utf8')).toContain(
        'func (r *InstanceService) LogsStreaming(',
      );
      expect(readFileSync(join(directory, 'conformance/calls.go'), 'utf8')).toContain(
        'client.Instances.LogsStreaming(',
      );
      expect(report).toMatchObject({
        faults: [
          'call 1: the Go driver runs instances.logs only in the consumeStream mode, as its call streams',
        ],
        outcomes: [{ result: ['line 1', 'line 2'] }, {}],
      });
      expect(received.map(({ target }) => target)).toEqual(['GET /instances/i1/logs']);
    },
  );
});
