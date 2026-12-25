import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { ConformanceCallShape, type IOutputFile, UnwritableShapeKind } from '@stainlex/writer-kit';
import { afterAll, describe, expect, it } from 'vitest';

import { createTypescriptModule } from '../typescript.module.js';
import { compileStrictly } from '../test-support/typescript-compile.spec-support.js';
import { requireShape } from './unwritable-shape.spec-support.js';

const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);
const { typeScriptWriter, typeScriptConformanceDriver } =
  createTypescriptModule(modelNamingService);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-web-socket-'));

/**
 * `@stainlex/conformance`'s built-fixtures directory, gitignored and ignored by ESLint. An SDK
 * compiled below it resolves `ws` and `@types/ws` from that package's pinned devDependencies (D78),
 * as a conformance fixture does.
 */
const conformanceFixturesDirectory = fileURLToPath(
  new URL('../../../../conformance/.fixtures/', import.meta.url),
);

/** The default websocket method: the realtime socket, with both event unions and a query. */
const connectLine =
  '      connect: { type: websocket, path: /realtime, client_event_schema_uri: ClientEvent, server_event_schema_uri: ServerEvent, query_params_schema_uri: ConnectQuery }';

/** A bearer-token scheme and the client option that supplies it. */
const bearerScheme = ['  securitySchemes:', '    BearerAuth: { type: http, scheme: bearer }'];
const bearerOption = [
  'client_settings:',
  '  opts:',
  '    token: { type: string, auth: { security_scheme: BearerAuth } }',
];

/**
 * Two schemes under per-endpoint security (edition 2026-01-30), with a root `security` list of the
 * bearer scheme alone, which the websocket method inherits.
 */
const perEndpointVariant = {
  componentLines: [
    ...bearerScheme,
    '    ApiKeyAuth: { type: apiKey, in: header, name: X-Api-Key }',
  ],
  configLines: [
    'edition: 2026-01-30',
    'security: [{ BearerAuth: [] }]',
    ...bearerOption,
    '    api_key: { type: string, auth: { security_scheme: ApiKeyAuth } }',
  ],
};

/** What one variant of the realtime SDK is made of, beside its websocket method. */
interface IWebSocketSdkVariant {
  /** The method's line under `resources.realtime.methods`. */
  webSocketLine?: string;
  /** Lines under `components:` before the schemas, such as security schemes. */
  componentLines?: readonly string[];
  /** Config lines before `targets`, such as `client_settings` or `settings`. */
  configLines?: readonly string[];
  /** Lines under `resources.realtime`, after its methods, such as `subresources` or `models`. */
  realtimeLines?: readonly string[];
  /** The `health` line under `resources.$client.methods`, `health: get /health` unless given. */
  healthLine?: string;
}

/** A spec with one HTTP endpoint, the two event unions of a realtime socket and its query. */
function buildSpecYaml(componentLines: readonly string[]): string {
  return [
    'openapi: 3.1.0',
    'info: { title: Realtime API, version: 1.0.0 }',
    'paths:',
    '  /health:',
    '    get:',
    "      responses: { '200': { description: OK } }",
    '  /realtime/sessions:',
    '    get:',
    "      responses: { '200': { description: OK } }",
    'components:',
    ...componentLines,
    '  schemas:',
    '    ClientEvent:',
    '      oneOf: [{ $ref: "#/components/schemas/Ping" }, { $ref: "#/components/schemas/Say" }]',
    '      discriminator: { propertyName: type }',
    '    ServerEvent:',
    '      oneOf: [{ $ref: "#/components/schemas/Pong" }, { $ref: "#/components/schemas/Said" }]',
    '      discriminator: { propertyName: type }',
    '    Ping:',
    '      type: object',
    '      required: [type]',
    '      properties: { type: { const: ping } }',
    '    Say:',
    '      type: object',
    '      required: [type, text]',
    '      properties: { type: { const: say }, text: { type: string } }',
    '    Pong:',
    '      type: object',
    '      required: [type]',
    '      properties: { type: { const: pong } }',
    '    Said:',
    '      type: object',
    '      required: [type, text]',
    '      properties: { type: { const: said }, text: { type: string } }',
    '    ConnectQuery:',
    '      type: object',
    '      properties: { model: { type: string } }',
    '    LossyServerEvent:',
    '      oneOf: [{ $ref: "#/components/schemas/Pong" }, { $ref: "#/components/schemas/Shout" }]',
    '      discriminator: { propertyName: type }',
    '    Shout:',
    '      type: object',
    '      required: [type]',
    '      properties:',
    '        type: { const: shout, x-stainless-skip: [typescript] }',
    '    QueryText:',
    '      type: string',
    '',
  ].join('\n');
}

/**
 * Builds the SDK model of a config whose `realtime` resource has a websocket method.
 *
 * @param variant - the method, the security schemes and the extra config.
 * @returns the SDK model.
 */
async function buildModel(variant: IWebSocketSdkVariant = {}): Promise<ISdkModel> {
  const directory = mkdtempSync(join(temporaryDirectory, 'build-'));
  const specPath = join(directory, 'openapi.yml');
  const configPath = join(directory, 'stainless.yml');
  writeFileSync(specPath, buildSpecYaml(variant.componentLines ?? []));
  writeFileSync(
    configPath,
    [
      'organization: { name: acme }',
      'environments: { production: https://api.acme.example }',
      ...(variant.configLines ?? []),
      'targets:',
      '  typescript: { package_name: acme }',
      'resources:',
      '  $client:',
      '    methods:',
      variant.healthLine ?? '      health: get /health',
      '  realtime:',
      '    methods:',
      variant.webSocketLine ?? connectLine,
      ...(variant.realtimeLines ?? []),
      '',
    ].join('\n'),
  );
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(configPath, collector);
  const config = configModule.configValidationService.validate(configDocument, collector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [specPath],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    collector,
  );
  if (config === null || spec === null) {
    throw new Error('the realtime spec did not load');
  }
  return sdkModelBuilderService.build(
    {
      spec,
      configDocument,
      config,
      editions: configModule.editionService.resolve(config, collector, configDocument.positions),
      extensionScanTargets: { enabledTargets: ['typescript'], generatedTargets: ['typescript'] },
      reservedTypeNames: ['Array', 'Record'],
    },
    collector,
  );
}

/**
 * Builds and writes one variant of the realtime SDK.
 *
 * @param variant - the method, the security schemes and the extra config.
 * @returns the written files.
 */
async function writeSdk(variant: IWebSocketSdkVariant = {}): Promise<readonly IOutputFile[]> {
  return typeScriptWriter.write(await buildModel(variant), context);
}

/**
 * Finds one written file's content.
 *
 * @param files - the written files.
 * @param path - its path.
 */
function contentOf(files: readonly IOutputFile[], path: string): string {
  const file = files.find((candidate) => candidate.path === path);
  if (file === undefined) {
    throw new Error(`${path} was not written`);
  }
  return file.content;
}

/** Every module specifier a file imports or re-exports from. */
function listModuleSpecifiers(content: string): string[] {
  return [...content.matchAll(/\bfrom '([^']+)'/g)].map(([, specifier]) => specifier ?? '');
}

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

describe('the TypeScript WebSocket classes (F14, MB-8)', () => {
  it('realtime gets ws.ts with class RealtimeWS', async () => {
    const files = await writeSdk();
    const nodeClass = contentOf(files, 'src/resources/realtime/ws.ts');

    expect(nodeClass).toContain("import * as WS from 'ws';");
    expect(nodeClass).toContain(
      'export class RealtimeWS extends WebSocketConnection<\n  RealtimeClientEvent,\n  RealtimeServerEvent,\n',
    );
    expect(nodeClass).toContain("super(client, '/realtime', 'type', options);");
    expect(nodeClass).toContain('return openNodeSocket(WS.WebSocket, url, headers, listeners);');
    expect(contentOf(files, 'src/resources/realtime.ts')).toMatch(
      /export type RealtimeClientEvent =[\s\S]*export type RealtimeServerEvent =[\s\S]*export interface RealtimeConnectParams/,
    );
  });

  it('an unauthenticated API also gets websocket.ts with class RealtimeWebSocket', async () => {
    const files = await writeSdk();
    const browserClass = contentOf(files, 'src/resources/realtime/websocket.ts');

    expect(browserClass).toContain('export class RealtimeWebSocket extends WebSocketConnection<');
    expect(browserClass).toContain('return openBrowserSocket(url, listeners);');
    expect(listModuleSpecifiers(browserClass)).not.toContain('ws');
  });

  it('under per-endpoint security the handshake passes the root security as __security, as an HTTP method does', async () => {
    const files = await writeSdk(perEndpointVariant);
    const nodeClass = contentOf(files, 'src/resources/realtime/ws.ts').replace(/\s+/g, ' ');

    expect(nodeClass).toContain(
      "super(client, '/realtime', 'type', { ...options, __security: { bearerAuth: true } });",
    );
  });

  it('under per-endpoint security with no root list the handshake passes __security: {}, so it sends no credential (UNCONFIRMED)', async () => {
    const files = await writeSdk({
      ...perEndpointVariant,
      configLines: perEndpointVariant.configLines.filter((line) => !line.startsWith('security:')),
    });
    const nodeClass = contentOf(files, 'src/resources/realtime/ws.ts').replace(/\s+/g, ' ');

    expect(nodeClass).toContain(
      "super(client, '/realtime', 'type', { ...options, __security: {} });",
    );
  });

  it('without per-endpoint security the handshake passes the options alone, so every credential is sent', async () => {
    const files = await writeSdk({ componentLines: bearerScheme, configLines: bearerOption });

    expect(contentOf(files, 'src/resources/realtime/ws.ts')).toContain(
      "super(client, '/realtime', 'type', options);",
    );
  });

  it('a bearer-auth API gets no websocket.ts', async () => {
    const files = await writeSdk({ componentLines: bearerScheme, configLines: bearerOption });

    expect(files.map(({ path }) => path)).toContain('src/resources/realtime/ws.ts');
    expect(files.map(({ path }) => path)).not.toContain('src/resources/realtime/websocket.ts');
  });

  it('the root index never imports ws: only ws.ts names it, and nothing imports ws.ts or websocket.ts', async () => {
    const files = await writeSdk();
    const importers = files.filter(({ content }) => listModuleSpecifiers(content).includes('ws'));
    const classFilePaths = ['src/resources/realtime/ws.ts', 'src/resources/realtime/websocket.ts'];
    const classImporters = files.filter(({ path, content }) =>
      listModuleSpecifiers(content).some(
        (specifier) =>
          specifier.startsWith('.') &&
          classFilePaths.includes(`${posix.join(posix.dirname(path), specifier)}.ts`),
      ),
    );

    expect(importers.map(({ path }) => path)).toEqual(['src/resources/realtime/ws.ts']);
    expect(classImporters.map(({ path }) => path)).toEqual([]);
    expect(contentOf(files, 'src/index.ts')).not.toMatch(/RealtimeWS|RealtimeWebSocket/);
  });

  it('the fixture compiles with @types/ws resolved from @stainlex/conformance', async () => {
    mkdirSync(conformanceFixturesDirectory, { recursive: true });
    const parentDirectory = mkdtempSync(join(conformanceFixturesDirectory, 'web-socket-spec-'));
    try {
      const unauthenticated = compileStrictly(await writeSdk(), parentDirectory, 'acme');
      const bearer = compileStrictly(
        await writeSdk({ componentLines: bearerScheme, configLines: bearerOption }),
        parentDirectory,
        'acme',
      );

      expect(unauthenticated.output).toBe('');
      expect(unauthenticated.status).toBe(0);
      const perEndpoint = compileStrictly(
        await writeSdk(perEndpointVariant),
        parentDirectory,
        'acme',
      );

      expect(bearer.output).toBe('');
      expect(bearer.status).toBe(0);
      expect(perEndpoint.output).toBe('');
      expect(perEndpoint.status).toBe(0);
    } finally {
      rmSync(parentDirectory, { recursive: true, force: true });
    }
  });

  it("the name map's webSocket entry names the written ws.ts and RealtimeWS (task 66)", async () => {
    const model = await buildModel();
    const files = await typeScriptWriter.write(model, context);
    const entry = typeScriptConformanceDriver
      .buildNameMap(model)
      .methods.find(({ neutral }) => neutral === 'realtime.connect');

    expect(entry).toEqual({
      neutral: 'realtime.connect',
      memberPath: ['realtime', 'connect'],
      positionalArguments: [],
      hasParamsArgument: false,
      callShape: ConformanceCallShape.webSocket,
      hasRequestOptionsArgument: false,
      webSocketEntry: { modulePath: 'resources/realtime/ws', className: 'RealtimeWS' },
      browserWebSocketEntry: {
        modulePath: 'resources/realtime/websocket',
        className: 'RealtimeWebSocket',
      },
    });
    const paths = files.map(({ path }) => path);
    expect(paths).toContain(`src/${entry?.webSocketEntry?.modulePath}.ts`);
    expect(paths).toContain(`src/${entry?.browserWebSocketEntry?.modulePath}.ts`);
  });

  it("a bearer-auth API's name-map entry has no browser class, as it gets no websocket.ts (task 78)", async () => {
    const model = await buildModel({ componentLines: bearerScheme, configLines: bearerOption });
    const entry = typeScriptConformanceDriver
      .buildNameMap(model)
      .methods.find(({ neutral }) => neutral === 'realtime.connect');

    expect(entry?.webSocketEntry).toEqual({
      modulePath: 'resources/realtime/ws',
      className: 'RealtimeWS',
    });
    expect(entry?.browserWebSocketEntry).toBeNull();
  });

  it('a websocket method skipped for TypeScript has no name-map entry (task 66)', async () => {
    const model = await buildModel({
      webSocketLine: `${connectLine.slice(0, -2)}, skip: [typescript] }`,
    });

    expect(
      typeScriptConformanceDriver.buildNameMap(model).methods.map(({ neutral }) => neutral),
    ).not.toContain('realtime.connect');
  });

  it('ships the WebSocket runtime with the classes', async () => {
    const paths = (await writeSdk()).map(({ path }) => path);

    expect(paths).toContain('src/core/websocket.ts');
    expect(paths).toContain('src/internal/ws/node-socket.ts');
  });
});

describe('what TypeScript refuses about a websocket method (F14, P1 writer rule)', () => {
  it('a websocket method raises no Unsupported shape for TypeScript', async () => {
    expect(typeScriptWriter.findUnwritableShapes(await buildModel())).toEqual([]);
  });

  it('a websocket method skipped for TypeScript writes no class and ships no WebSocket runtime', async () => {
    const model = await buildModel({
      webSocketLine:
        '      connect: { type: websocket, path: /realtime, client_event_schema_uri: ClientEvent, server_event_schema_uri: ServerEvent, skip: [typescript] }',
    });
    const paths = (await typeScriptWriter.write(model, context)).map(({ path }) => path);

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    expect(paths.filter((path) => /\/(ws|websocket)\.ts$|^src\/internal\/ws\//.test(path))).toEqual(
      [],
    );
  });

  it('a websocket path with a path parameter is refused, since the classes take no path values', async () => {
    const model = await buildModel({
      webSocketLine:
        '      connect: { type: websocket, path: "/realtime/{session_id}", client_event_schema_uri: ClientEvent, server_event_schema_uri: ServerEvent }',
    });

    expect(
      requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.webSocketPathParameter,
      ),
    ).toEqual({
      kind: UnwritableShapeKind.webSocketPathParameter,
      specPointer: null,
      configKeyPath: 'resources.realtime.methods.connect',
      owner: 'F14 (phase 2)',
      description:
        'websocket method realtime.connect: its path /realtime/{session_id} has path parameters, which the WebSocket classes cannot fill',
      userPhrase: 'WebSocket methods with path parameters are not supported',
    });
  });

  it('a sub-resource named ws collides with the Node class file', async () => {
    const model = await buildModel({
      realtimeLines: [
        '    subresources:',
        '      ws:',
        '        methods:',
        '          list: get /realtime/sessions',
      ],
    });

    expect(
      requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.filePathCollision,
      ).description,
    ).toBe(
      'resource realtime.ws: its file src/resources/realtime/ws.ts would replace that of the Node WebSocket class of resource realtime',
    );
  });

  it('a server union with a variant TypeScript writes without the discriminator is refused', async () => {
    const model = await buildModel({
      webSocketLine:
        '      connect: { type: websocket, path: /realtime, client_event_schema_uri: ClientEvent, server_event_schema_uri: LossyServerEvent }',
    });

    expect(
      requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.webSocketEventShape,
      ),
    ).toEqual({
      kind: UnwritableShapeKind.webSocketEventShape,
      specPointer: null,
      configKeyPath: 'resources.realtime.methods.connect',
      owner: 'F14 (phase 2)',
      description:
        'websocket method realtime.connect: its server events are not all objects declaring type, which the WebSocket classes need',
      userPhrase: 'WebSocket events or queries of this shape are not supported',
    });
  });

  it('a query that is not an object is refused', async () => {
    const model = await buildModel({
      webSocketLine:
        '      connect: { type: websocket, path: /realtime, client_event_schema_uri: ClientEvent, server_event_schema_uri: ServerEvent, query_params_schema_uri: QueryText }',
    });

    expect(
      requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.webSocketEventShape,
      ).description,
    ).toBe(
      'websocket method realtime.connect: its query is not an object, which the WebSocket classes need',
    );
  });

  it('an event type named like a model is refused rather than declared twice', async () => {
    const model = await buildModel({
      realtimeLines: ['    models:', "      realtime_server_event: '#/components/schemas/Pong'"],
    });

    expect(
      requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.webSocketTypeNameClash,
      ),
    ).toEqual({
      kind: UnwritableShapeKind.webSocketTypeNameClash,
      specPointer: null,
      configKeyPath: 'resources.realtime.methods.connect',
      owner: 'F14 (phase 2)',
      description:
        'websocket method realtime.connect: its type name RealtimeServerEvent is a name another type already has',
      userPhrase: 'a WebSocket event or query type name is already taken by another type',
    });
  });

  it('a handshake whose root alternative needs two schemes on one header together is refused under per-endpoint security (F11, task 508)', async () => {
    const model = await buildModel({
      componentLines: [
        '  securitySchemes:',
        '    FirstAuth: { type: http, scheme: bearer }',
        '    SecondAuth: { type: http, scheme: bearer }',
      ],
      configLines: [
        'edition: 2026-01-30',
        'security: [{ FirstAuth: [], SecondAuth: [] }]',
        'client_settings:',
        '  opts:',
        '    first: { type: string, auth: { security_scheme: FirstAuth } }',
        '    second: { type: string, auth: { security_scheme: SecondAuth } }',
      ],
      healthLine: '      health: { endpoint: get /health, skip: [typescript] }',
    });

    const shapes = typeScriptWriter.findUnwritableShapes(model);
    expect(shapes.map(({ kind }) => kind)).toEqual([UnwritableShapeKind.duplicateAuthHeader]);
    expect(requireShape(shapes, UnwritableShapeKind.duplicateAuthHeader).description).toContain(
      'FirstAuth + SecondAuth',
    );
  });

  it('an event type that uses a model TypeScript leaves out is refused', async () => {
    const model = await buildModel({
      realtimeLines: [
        '    models:',
        "      pong: { openapi_uri: '#/components/schemas/Pong', skip: [typescript] }",
      ],
    });

    expect(
      requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.excludedModelUsed,
      ).description,
    ).toBe(
      'model Pong: it is excluded from typescript (skip, only or an x-stainless skip) but a written type uses it',
    );
  });
});
