import {
  DiagnosticSeverity,
  type IDiagnostic,
  PipelineStoppedException,
} from '@stainlex/diagnostics';
import { describe, expect, it } from 'vitest';

import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IResourceModel } from '../interfaces/i-resource-model.js';
import type { IWebSocketMethodModel } from '../interfaces/i-web-socket-method-model.js';
import type { TypeReference } from '../interfaces/i-type-reference.js';
import { buildInlineSdkModel, type IInlineBuild } from './sdk-model-build.spec-support.js';

/**
 * A spec with discriminated event unions for a realtime socket, the shapes each check refuses, and
 * one HTTP endpoint for the methods beside the socket.
 */
const specYaml = [
  'openapi: 3.1.0',
  'info: { title: Realtime API, version: 1.0.0 }',
  'paths:',
  '  /health:',
  '    get:',
  "      responses: { '200': { description: OK } }",
  'components:',
  '  schemas:',
  '    ClientEvent:',
  '      oneOf: [{ $ref: "#/components/schemas/Ping" }, { $ref: "#/components/schemas/Say" }]',
  '      discriminator: { propertyName: type }',
  '    ServerEvent:',
  '      oneOf: [{ $ref: "#/components/schemas/Hello" }, { $ref: "#/components/schemas/Ack" }]',
  '      discriminator: { propertyName: type }',
  '    Ping:',
  '      type: object',
  '      properties: { type: { const: ping } }',
  '    Say:',
  '      type: object',
  '      properties: { type: { type: string, enum: [say] }, text: { type: string } }',
  '    Hello:',
  '      type: object',
  '      properties: { type: { const: hello } }',
  '    Ack:',
  '      type: object',
  '      properties: { type: { const: ack } }',
  '    Untyped:',
  '      type: object',
  '      properties: { text: { type: string } }',
  '    Loose:',
  '      type: object',
  '      properties: { type: { type: string } }',
  '    Plain:',
  '      type: object',
  '      properties: { type: { const: plain } }',
  '    Undiscriminated:',
  '      oneOf: [{ $ref: "#/components/schemas/Hello" }, { $ref: "#/components/schemas/Ack" }]',
  '    WithUntyped:',
  '      oneOf: [{ $ref: "#/components/schemas/Hello" }, { $ref: "#/components/schemas/Untyped" }]',
  '      discriminator: { propertyName: type }',
  '    AllSkipped:',
  '      oneOf: [{ $ref: "#/components/schemas/Untyped" }, { $ref: "#/components/schemas/Loose" }]',
  '      discriminator: { propertyName: type }',
  '    WithLoose:',
  '      oneOf: [{ $ref: "#/components/schemas/Hello" }, { $ref: "#/components/schemas/Loose" }]',
  '      discriminator: { propertyName: type }',
  '    ConnectQuery:',
  '      type: object',
  '      properties: { model: { type: string } }',
].join('\n');

/** The config head every variant shares: no resources yet. */
const configHead = [
  'organization: { name: acme }',
  'environments: { production: https://api.acme.example }',
  'targets:',
  '  typescript: { package_name: acme }',
].join('\n');

/**
 * The head of `resources`, with one HTTP method on the client, so the findings of a method that is
 * left out are not hidden by `NoHTTPMethodFound`, which a websocket-only SDK raises only when its
 * websocket method is left out (OD-17).
 */
const resourcesHead = ['resources:', '  $client:', '    methods:', '      health: get /health'];

/** A valid websocket method, written on one line under a resource's `methods`. */
const connectMethod =
  "      connect: { type: websocket, path: /realtime, client_event_schema_uri: '#/components/schemas/ClientEvent', server_event_schema_uri: ServerEvent }";

/**
 * Builds the spec against a config with the given lines after the head.
 *
 * @param lines - the config lines, `resources:` and `settings:` included.
 * @returns the model and every finding.
 */
function buildWith(lines: readonly string[]): Promise<IInlineBuild> {
  return buildInlineSdkModel(specYaml, `${configHead}\n${lines.join('\n')}\n`);
}

/**
 * Builds a `realtime` resource whose `connect` method has the given event schemas.
 *
 * @param clientEvent - the `client_event_schema_uri`.
 * @param serverEvent - the `server_event_schema_uri`.
 */
function buildWithEvents(clientEvent: string, serverEvent: string): Promise<IInlineBuild> {
  return buildWith([
    ...resourcesHead,
    '  realtime:',
    '    methods:',
    `      connect: { type: websocket, path: /realtime, client_event_schema_uri: '${clientEvent}', server_event_schema_uri: '${serverEvent}' }`,
  ]);
}

/** Finds a top-level resource by name. */
function requireResource(resources: readonly IResourceModel[], name: string): IResourceModel {
  const resource = resources.find((candidate) => candidate.name === name);
  if (resource === undefined) {
    throw new Error(`no resource ${name}`);
  }
  return resource;
}

/** Reads the websocket method of the `realtime` resource, failing when it was left out. */
function requireWebSocketMethod({ model }: IInlineBuild): IWebSocketMethodModel {
  const method = requireResource(model.resources, 'realtime').webSocketMethod;
  if (method === null) {
    throw new Error('the realtime resource has no websocket method');
  }
  return method;
}

/** Lists the names of a union's variants, or fails when the type is not a union. */
function listVariantNames(type: TypeReference): string[] {
  if (type.kind !== TypeReferenceKind.union) {
    throw new Error(`expected a union, got ${type.kind}`);
  }
  return type.variants.map(({ name }) => name);
}

/** Lists the code and severity of each finding of the given codes. */
function listFindings(
  diagnostics: readonly IDiagnostic[],
  codes: readonly string[],
): Array<[string, DiagnosticSeverity]> {
  return diagnostics
    .filter(({ code }) => codes.includes(code))
    .map(({ code, severity }) => [code, severity]);
}

/** Every code a websocket method raises, and the variant-key findings beside them. */
const webSocketCodes = [
  'WebSocket/EventSchemaIsNotAUnion',
  'WebSocket/EventSchemaIsNotADiscriminatedUnion',
  'WebSocket/EventMissingDiscriminator',
  'WebSocket/EventDiscriminatorNotAnEnum',
  'WebSocket/MultipleMethodsOnResource',
  'WebSocket/DependenciesRequiredButNoEndpoints',
  'Schema/DiscriminatedUnionVariantMissingProperty',
  'Reference/NotFound',
  'Config/SchemaViolation',
  'Config/KeyNotApplicable',
  'Config/NotYetHonoured',
];

describe('WebSocketMethodService (F14; MB-6, MB-7, MB-13)', () => {
  it('a valid method gives client and server unions with discriminator type', async () => {
    const build = await buildWith([
      ...resourcesHead,
      '  realtime:',
      '    methods:',
      "      connect: { type: websocket, path: /realtime, client_event_schema_uri: '#/components/schemas/ClientEvent', server_event_schema_uri: ServerEvent, query_params_schema_uri: '$.components.schemas.ConnectQuery', description: Opens the realtime socket., summary: Realtime socket., skip: [go] }",
    ]);
    const method = requireWebSocketMethod(build);

    expect(listFindings(build.diagnostics, webSocketCodes)).toEqual([]);
    expect(method).toMatchObject({
      name: 'connect',
      path: '/realtime',
      clientDiscriminator: 'type',
      serverDiscriminator: 'type',
      description: 'Opens the realtime socket.',
      summary: 'Realtime socket.',
      excludedTargets: ['go'],
      cli: { isEnabled: true },
      configKeyPath: 'resources.realtime.methods.connect',
    });
    expect(listVariantNames(method.clientEvent)).toEqual(['Ping', 'Say']);
    expect(listVariantNames(method.serverEvent)).toEqual(['Hello', 'Ack']);
    expect(method.clientEvent).toMatchObject({ discriminatorProperty: 'type' });
    expect(method.query?.kind).toBe(TypeReferenceKind.object);
    expect(requireResource(build.model.resources, 'realtime').methods).toEqual([]);
    expect(build.model.client.requiresWebSocketDependencies).toBe(false);
  });

  it('a method takes the root security as its alternatives, having no operation of its own', async () => {
    const securedSpec = specYaml
      .replace('paths:', 'security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }]\npaths:')
      .replace(
        'components:\n  schemas:',
        [
          'components:',
          '  securitySchemes:',
          '    BearerAuth: { type: http, scheme: bearer }',
          '    ApiKeyAuth: { type: apiKey, in: header, name: X-Api-Key }',
          '  schemas:',
        ].join('\n'),
      );
    const build = await buildInlineSdkModel(
      securedSpec,
      `${configHead}\n${[...resourcesHead, '  realtime:', '    methods:', connectMethod].join('\n')}\n`,
    );

    expect(requireWebSocketMethod(build).securityAlternatives).toEqual([
      [{ schemeName: 'BearerAuth', scopes: [] }],
      [{ schemeName: 'ApiKeyAuth', scopes: [] }],
    ]);
    expect(
      requireWebSocketMethod(await buildWithEvents('ClientEvent', 'ServerEvent'))
        .securityAlternatives,
    ).toEqual([]);
  });

  it('an event schema that is not a union is WebSocket/EventSchemaIsNotAUnion and the method is left out', async () => {
    const build = await buildWithEvents('#/components/schemas/Ping', 'ServerEvent');

    expect(listFindings(build.diagnostics, webSocketCodes)).toEqual([
      ['WebSocket/EventSchemaIsNotAUnion', DiagnosticSeverity.error],
    ]);
    expect(requireResource(build.model.resources, 'realtime').webSocketMethod).toBeNull();
  });

  it('a union with no discriminator is WebSocket/EventSchemaIsNotADiscriminatedUnion and the method is left out', async () => {
    const build = await buildWithEvents('ClientEvent', 'Undiscriminated');

    expect(listFindings(build.diagnostics, webSocketCodes)).toEqual([
      ['WebSocket/EventSchemaIsNotADiscriminatedUnion', DiagnosticSeverity.error],
    ]);
    expect(requireResource(build.model.resources, 'realtime').webSocketMethod).toBeNull();
  });

  it('a variant without the discriminator property is WebSocket/EventMissingDiscriminator and skipped', async () => {
    const build = await buildWithEvents('ClientEvent', 'WithUntyped');

    expect(listFindings(build.diagnostics, webSocketCodes)).toEqual([
      ['WebSocket/EventMissingDiscriminator', DiagnosticSeverity.warning],
    ]);
    expect(listVariantNames(requireWebSocketMethod(build).serverEvent)).toEqual(['Hello']);
  });

  it('a variant whose discriminator is not a one-value enum or const is WebSocket/EventDiscriminatorNotAnEnum and skipped', async () => {
    const build = await buildWithEvents('ClientEvent', 'WithLoose');

    expect(listFindings(build.diagnostics, webSocketCodes)).toEqual([
      ['WebSocket/EventDiscriminatorNotAnEnum', DiagnosticSeverity.warning],
    ]);
    expect(listVariantNames(requireWebSocketMethod(build).serverEvent)).toEqual(['Hello']);
  });

  it('an event schema uri that names no schema is Reference/NotFound and the method is left out', async () => {
    const build = await buildWithEvents('#/components/schemas/Missing', 'ServerEvent');

    expect(listFindings(build.diagnostics, webSocketCodes)).toEqual([
      ['Reference/NotFound', DiagnosticSeverity.error],
    ]);
    expect(build.diagnostics.find(({ code }) => code === 'Reference/NotFound')?.message).toBe(
      'resources.realtime.methods.connect.client_event_schema_uri names #/components/schemas/Missing, which is no schema of the spec, so the websocket method is not generated.',
    );
    expect(requireResource(build.model.resources, 'realtime').webSocketMethod).toBeNull();
  });

  it('a missing event schema uri is Config/SchemaViolation, located at the method', async () => {
    const build = await buildWith([
      ...resourcesHead,
      '  realtime:',
      '    methods:',
      '      connect: { type: websocket, path: /realtime, client_event_schema_uri: ClientEvent }',
    ]);
    const finding = build.diagnostics.find(({ code }) => code === 'Config/SchemaViolation');

    expect(listFindings(build.diagnostics, webSocketCodes)).toEqual([
      ['Config/SchemaViolation', DiagnosticSeverity.error],
    ]);
    expect(finding?.location.config?.keyPath).toBe('resources.realtime.methods.connect');
    expect(requireResource(build.model.resources, 'realtime').webSocketMethod).toBeNull();
  });

  it('a missing path is Config/SchemaViolation and the method is left out', async () => {
    const build = await buildWith([
      ...resourcesHead,
      '  realtime:',
      '    methods:',
      '      connect: { type: websocket, client_event_schema_uri: ClientEvent, server_event_schema_uri: ServerEvent }',
    ]);

    expect(listFindings(build.diagnostics, webSocketCodes)).toEqual([
      ['Config/SchemaViolation', DiagnosticSeverity.error],
    ]);
    expect(requireResource(build.model.resources, 'realtime').webSocketMethod).toBeNull();
  });

  it('a JMESPath event schema uri is Config/NotYetHonoured and the method is left out', async () => {
    const build = await buildWithEvents('components.schemas.ClientEvent', 'ServerEvent');

    expect(listFindings(build.diagnostics, webSocketCodes)).toEqual([
      ['Config/NotYetHonoured', DiagnosticSeverity.error],
    ]);
    expect(requireResource(build.model.resources, 'realtime').webSocketMethod).toBeNull();
  });

  it('a JSONPath event schema uri matching several schemas is Reference/NotFound', async () => {
    const build = await buildWithEvents('$.components.schemas.*', 'ServerEvent');

    expect(listFindings(build.diagnostics, webSocketCodes)).toEqual([
      ['Reference/NotFound', DiagnosticSeverity.error],
    ]);
    expect(build.diagnostics.find(({ code }) => code === 'Reference/NotFound')?.message).toMatch(
      /matches \d+ schemas, and must match exactly one/,
    );
  });

  it('an event union whose every variant is skipped is refused, not left empty', async () => {
    const build = await buildWithEvents('ClientEvent', 'AllSkipped');

    expect(listFindings(build.diagnostics, webSocketCodes)).toEqual([
      ['WebSocket/EventSchemaIsNotADiscriminatedUnion', DiagnosticSeverity.error],
      ['WebSocket/EventMissingDiscriminator', DiagnosticSeverity.warning],
      ['WebSocket/EventDiscriminatorNotAnEnum', DiagnosticSeverity.warning],
    ]);
    expect(requireResource(build.model.resources, 'realtime').webSocketMethod).toBeNull();
  });

  it('a websocket-only SDK builds without NoHTTPMethodFound (OD-17)', async () => {
    const build = await buildWith(['resources:', '  realtime:', '    methods:', connectMethod]);

    expect(build.diagnostics.map(({ code }) => code)).not.toContain('NoHTTPMethodFound');
    expect(requireWebSocketMethod(build).name).toBe('connect');
  });

  it('a websocket-only SDK whose method is refused still stops with NoHTTPMethodFound', async () => {
    const build = buildWith([
      'resources:',
      '  realtime:',
      '    methods:',
      connectMethod.replace('ServerEvent', 'Missing'),
    ]);

    await expect(build).rejects.toBeInstanceOf(PipelineStoppedException);
  });

  it("a refused websocket method's skip and only are still checked", async () => {
    const build = await buildWith([
      ...resourcesHead,
      '  realtime:',
      '    methods:',
      connectMethod,
      connectMethod
        .replace('connect:', 'reconnect:')
        .replace(' }', ', skip: [go], only: [typescript] }'),
    ]);

    expect(build.diagnostics.map(({ code }) => code)).toContain('Unsupported/SkipAndOnly');
  });

  it('a second websocket method on one resource is refused', async () => {
    const build = await buildWith([
      ...resourcesHead,
      '  realtime:',
      '    methods:',
      connectMethod,
      connectMethod.replace('connect:', 'reconnect:'),
    ]);

    expect(listFindings(build.diagnostics, webSocketCodes)).toEqual([
      ['WebSocket/MultipleMethodsOnResource', DiagnosticSeverity.error],
    ]);
    expect(requireWebSocketMethod(build).name).toBe('connect');
  });

  it('require_websocket_dependencies without a websocket method warns', async () => {
    const build = await buildWith([
      ...resourcesHead,
      'settings:',
      '  require_websocket_dependencies: true',
    ]);

    expect(listFindings(build.diagnostics, webSocketCodes)).toEqual([
      ['WebSocket/DependenciesRequiredButNoEndpoints', DiagnosticSeverity.warning],
    ]);
    expect(build.model.client.requiresWebSocketDependencies).toBe(true);
  });

  it('require_websocket_dependencies with a websocket method is quiet', async () => {
    const build = await buildWith([
      ...resourcesHead,
      '  realtime:',
      '    methods:',
      connectMethod,
      'settings:',
      '  require_websocket_dependencies: true',
    ]);

    expect(listFindings(build.diagnostics, webSocketCodes)).toEqual([]);
    expect(build.model.client.requiresWebSocketDependencies).toBe(true);
  });

  it('reports the keys each variant cannot apply: http keys on a websocket method, websocket keys on an http one', async () => {
    const build = await buildWith([
      ...resourcesHead,
      '  realtime:',
      '    methods:',
      "      connect: { type: websocket, path: /realtime, client_event_schema_uri: ClientEvent, server_event_schema_uri: ServerEvent, endpoint: 'get /health', deprecated: Old. }",
      '      check: { endpoint: get /health, path: /health, description: Checks health., summary: Health. }',
    ]);

    expect(
      build.diagnostics
        .filter(({ code }) => code.startsWith('Config/'))
        .map(({ code, location }) => [code, location.config?.keyPath]),
    ).toEqual(
      expect.arrayContaining([
        ['Config/KeyNotApplicable', 'resources.realtime.methods.connect.endpoint'],
        ['Config/NotYetHonoured', 'resources.realtime.methods.connect.deprecated'],
        ['Config/KeyNotApplicable', 'resources.realtime.methods.check.path'],
        ['Config/NotYetHonoured', 'resources.realtime.methods.check.description'],
        ['Config/NotYetHonoured', 'resources.realtime.methods.check.summary'],
      ]),
    );
    expect(requireWebSocketMethod(build).name).toBe('connect');
  });

  it('skip_test_reason on a websocket method raises Config/KeyNotApplicable, since no endpoint test is written for it (F35, OD-52)', async () => {
    const build = await buildWith([
      ...resourcesHead,
      '  realtime:',
      '    methods:',
      '      connect: { type: websocket, path: /realtime, client_event_schema_uri: ClientEvent, server_event_schema_uri: ServerEvent, skip_test_reason: needs a socket }',
    ]);

    expect(
      build.diagnostics
        .filter(({ code }) => code === 'Config/KeyNotApplicable')
        .map(({ location }) => location.config?.keyPath),
    ).toEqual(['resources.realtime.methods.connect.skip_test_reason']);
  });

  it('reports each foreign variant key once: webhook keys on websocket, http and alias methods, websocket keys on an alias', async () => {
    const build = await buildWith([
      ...resourcesHead,
      '  realtime:',
      '    methods:',
      '      connect: { type: websocket, path: /realtime, client_event_schema_uri: ClientEvent, server_event_schema_uri: ServerEvent, event_types: { hello: hello }, description: Opens it. }',
      '      check: { endpoint: get /health, discriminator: type, summary: Health. }',
      '      ping: { type: alias, to: check, webhook_key_opt: secret, path: /ping, description: Pings. }',
    ]);
    const configFindings = build.diagnostics
      .filter(({ code }) => code === 'Config/KeyNotApplicable' || code === 'Config/NotYetHonoured')
      .map(({ code, location }) => [code, location.config?.keyPath]);

    expect(configFindings).toEqual([
      ['Config/KeyNotApplicable', 'resources.realtime.methods.connect.event_types'],
      ['Config/KeyNotApplicable', 'resources.realtime.methods.check.discriminator'],
      ['Config/NotYetHonoured', 'resources.realtime.methods.check.summary'],
      ['Config/KeyNotApplicable', 'resources.realtime.methods.ping.webhook_key_opt'],
      ['Config/KeyNotApplicable', 'resources.realtime.methods.ping.path'],
      ['Config/NotYetHonoured', 'resources.realtime.methods.ping.description'],
    ]);
  });

  it('a websocket method on $client is Config/NotYetHonoured, since the client has no socket', async () => {
    const build = await buildWith([...resourcesHead, connectMethod]);

    expect(listFindings(build.diagnostics, webSocketCodes)).toEqual([
      ['Config/NotYetHonoured', DiagnosticSeverity.error],
    ]);
    expect(build.model.client.methods.map(({ name }) => name)).toEqual(['health']);
    expect(
      build.diagnostics
        .filter(({ code }) => code === 'Config/NotYetHonoured')
        .map(({ message, detail }) => ({ message, detail })),
    ).toEqual([
      {
        message:
          'resources.$client.methods.connect sits on $client, which has no WebSocket connection yet, so it is not generated.',
        detail: 'Owner: F14.',
      },
    ]);
  });
});
