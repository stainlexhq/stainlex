import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel, TypeReferenceKind } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { type IOutputFile, UnwritableShapeKind } from '@stainlex/writer-kit';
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
const { typeScriptWriter } = createTypescriptModule(modelNamingService);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-streaming-'));

/** The package name the generated tests import. */
const packageName = 'acme';

/** The resource file the streaming methods are written in. */
const resourcePath = 'src/resources/messages.ts';

/**
 * A spec of streaming endpoints (F14): a dual-mode create with a JSON response and an inline event
 * schema, an always-streaming event stream, two JSON Lines downloads, and a chat whose only
 * response is an event stream.
 */
const specYaml = `openapi: 3.1.0
info: { title: Messages API, version: 1.0.0 }
components:
  schemas:
    Message: { type: object, required: [id], properties: { id: { type: string } } }
    Event: { type: object, properties: { type: { type: string } } }
paths:
  /messages:
    post:
      requestBody:
        required: true
        content:
          application/json:
            schema: { type: object, required: [model], properties: { model: { type: string }, stream: { type: boolean } } }
      responses:
        '200':
          description: OK
          content:
            application/json: { schema: { $ref: '#/components/schemas/Message' } }
            text/event-stream:
              schema: { type: object, properties: { delta: { type: object, properties: { text: { type: string } } } } }
  /events:
    get:
      responses: { '200': { description: OK, content: { text/event-stream: { schema: { $ref: '#/components/schemas/Event' } } } } }
  /logs:
    get:
      parameters:
        - { name: tail, in: query, schema: { type: integer } }
      responses: { '200': { description: OK, content: { text/event-stream: { schema: { type: string } } } } }
  /results:
    get:
      responses: { '200': { description: OK, content: { application/x-jsonl: { schema: { $ref: '#/components/schemas/Event' } } } } }
  /tail:
    get:
      responses: { '200': { description: OK, content: { application/x-jsonl: { schema: { $ref: '#/components/schemas/Event' } } } } }
  /required:
    post:
      requestBody:
        required: true
        content:
          application/json:
            schema: { type: object, required: [model, stream], properties: { model: { type: string }, stream: { type: boolean } } }
      responses:
        '200':
          description: OK
          content:
            application/json: { schema: { $ref: '#/components/schemas/Message' } }
            text/event-stream: { schema: { $ref: '#/components/schemas/Event' } }
  /modes:
    post:
      requestBody:
        content:
          application/json:
            schema: { type: object, properties: { mode: { type: string } } }
      responses:
        '200':
          description: OK
          content:
            application/json: { schema: { $ref: '#/components/schemas/Message' } }
            text/event-stream: { schema: { $ref: '#/components/schemas/Event' } }
  /drafts:
    post:
      requestBody:
        content:
          application/json:
            schema: { type: object, properties: { prompt: { type: string }, stream: { type: boolean } } }
      responses:
        '200':
          description: OK
          content:
            application/json: { schema: { $ref: '#/components/schemas/Message' } }
            text/event-stream: { schema: { $ref: '#/components/schemas/Event' } }
  /threads:
    post:
      requestBody:
        content:
          application/json:
            schema: { type: object, properties: { meta: { type: object, properties: { tag: { type: string } } }, stream: { type: boolean } } }
      responses:
        '200':
          description: OK
          content:
            application/json: { schema: { $ref: '#/components/schemas/Message' } }
            text/event-stream: { schema: { $ref: '#/components/schemas/Event' } }
  /chats:
    post:
      requestBody:
        content:
          application/json:
            schema: { type: object, properties: { prompt: { type: string }, stream: { type: boolean } } }
      responses: { '200': { description: OK, content: { text/event-stream: { schema: { $ref: '#/components/schemas/Event' } } } } }
`;

/** Every streaming method form this spec writes. */
const writtenMethods: readonly string[] = [
  '      create: { endpoint: post /messages, streaming: { param_discriminator: stream } }',
  '      events: { endpoint: get /events, streaming: { param_discriminator: null } }',
  '      results: get /results',
  '      tail: { endpoint: get /tail, streaming: { type: jsonl, param_discriminator: null } }',
];

/**
 * Builds the SDK model of a config whose `messages` resource has the given methods.
 *
 * @param methodLines - the lines under `resources.messages.methods`.
 * @param extraLines - lines appended to the config, such as a `$client` resource.
 * @returns the SDK model.
 */
async function buildModel(
  methodLines: readonly string[],
  extraLines: readonly string[] = [],
): Promise<ISdkModel> {
  const directory = mkdtempSync(join(temporaryDirectory, 'build-'));
  const specPath = join(directory, 'openapi.yml');
  const configPath = join(directory, 'stainless.yml');
  writeFileSync(specPath, specYaml);
  writeFileSync(
    configPath,
    [
      'organization: { name: acme }',
      'environments: { production: https://api.acme.example }',
      'targets:',
      `  typescript: { package_name: ${packageName} }`,
      'resources:',
      '  messages:',
      '    models: { message: Message, event: Event }',
      '    methods:',
      ...methodLines,
      ...extraLines,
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
    throw new Error('the messages spec did not load');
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

/** The content of one written file, which must exist. */
function contentOf(files: readonly IOutputFile[], path: string): string {
  const file = files.find((candidate) => candidate.path === path);
  if (file === undefined) {
    throw new Error(`${path} was not written`);
  }
  return file.content;
}

/**
 * Collapses whitespace and drops trailing commas, so an assertion does not depend on how Prettier
 * wraps a call.
 */
function squash(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replace(/,\s*([)\]}])/g, ' $1')
    .replace(/([([])\s+/g, '$1')
    .replace(/\s+([)\]])/g, '$1')
    .replace(/\s+}/g, ' }');
}

/** Writes the SDK of the given methods and returns its `messages` resource file, squashed. */
async function writeResource(methodLines: readonly string[]): Promise<string> {
  const files = await typeScriptWriter.write(await buildModel(methodLines), context);
  return squash(contentOf(files, resourcePath));
}

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe('streaming methods in TypeScript (F14, AN-M2b 9-10)', () => {
  it('create has three overloads and stream: body.stream ?? false', async () => {
    const resource = await writeResource(writtenMethods);
    const streamType = 'Stream<MessageCreateStreamEvent>';

    expect(resource).toContain(
      `create(body: MessageCreateParamsNonStreaming, options?: RequestOptions): APIPromise<Message>; create(body: MessageCreateParamsStreaming, options?: RequestOptions): APIPromise<${streamType}>; create(body: MessageCreateParamsBase, options?: RequestOptions): APIPromise<${streamType} | Message>; create(body: MessageCreateParams, options?: RequestOptions): APIPromise<Message> | APIPromise<${streamType}> {`,
    );
    expect(resource).toContain(
      `return this._client.post('/messages', { body, ...options, stream: body.stream ?? false }) as APIPromise<Message> | APIPromise<${streamType}>;`,
    );
  });

  it('declares the split params types around the discriminator, and the inline event type', async () => {
    const resource = await writeResource(writtenMethods);

    expect(resource).toContain(
      'export interface MessageCreateParamsBase { model: string; stream?: boolean; }',
    );
    expect(resource).toContain(
      'export interface MessageCreateParamsNonStreaming extends MessageCreateParamsBase { stream?: false; }',
    );
    expect(resource).toContain(
      'export interface MessageCreateParamsStreaming extends MessageCreateParamsBase { stream: true; }',
    );
    expect(resource).toContain(
      'export type MessageCreateParams = MessageCreateParamsNonStreaming | MessageCreateParamsStreaming;',
    );
    expect(resource).toContain(
      'export interface MessageCreateStreamEvent { delta?: MessageCreateStreamEvent.Delta; }',
    );
    expect(resource).toContain("import { Stream } from '../core/streaming';");
  });

  it('re-declares the two mode types in the params namespace through the file itself (AN-M2b 10)', async () => {
    const resource = await writeResource(writtenMethods);

    expect(resource).toContain("import * as MessagesAPI from './messages';");
    expect(resource).toContain(
      'export namespace MessageCreateParams { export type MessageCreateParamsNonStreaming = MessagesAPI.MessageCreateParamsNonStreaming; export type MessageCreateParamsStreaming = MessagesAPI.MessageCreateParamsStreaming; }',
    );
  });

  it('re-exports <Base>Base from neither the resource namespace, the resources index nor the client namespace (AN-M2b 10)', async () => {
    const files = await typeScriptWriter.write(await buildModel(writtenMethods), context);
    const resource = squash(contentOf(files, resourcePath));
    const namespace = resource.slice(resource.indexOf('export declare namespace Messages'));

    expect(resource).toContain('export interface MessageCreateParamsBase {');
    expect(namespace).toContain(
      'type MessageCreateParamsNonStreaming as MessageCreateParamsNonStreaming',
    );
    expect(namespace).not.toContain('MessageCreateParamsBase');
    expect(contentOf(files, 'src/resources/index.ts')).not.toContain('MessageCreateParamsBase');
    expect(contentOf(files, 'src/client.ts')).not.toContain('MessageCreateParamsBase');
  });

  it("leaves a sub-resource's <Base>Base out of its parent's namespace, as AN's Beta namespace does (beta.d.ts)", async () => {
    const model = await buildModel(writtenMethods, [
      '    subresources:',
      '      drafts:',
      '        methods:',
      '          create: { endpoint: post /drafts, streaming: { param_discriminator: stream } }',
    ]);
    const files = await typeScriptWriter.write(model, context);
    const parent = contentOf(files, 'src/resources/messages/messages.ts');

    expect(contentOf(files, 'src/resources/messages/drafts.ts')).toContain(
      'export interface DraftCreateParamsBase {',
    );
    expect(parent).toContain(
      'export type DraftCreateParamsNonStreaming = DraftsAPI.DraftCreateParamsNonStreaming;',
    );
    expect(parent).not.toContain('DraftCreateParamsBase');
    expect(compileStrictly(files, temporaryDirectory, packageName)).toEqual({
      status: 0,
      output: '',
    });
  });

  it('a dual-mode $client method aliases its mode types through top-level.ts and compiles under strict', async () => {
    const model = await buildModel(writtenMethods, [
      '  $client:',
      '    methods:',
      '      draft: { endpoint: post /drafts, streaming: { param_discriminator: stream } }',
    ]);
    const files = await typeScriptWriter.write(model, context);

    expect(squash(contentOf(files, 'src/resources/top-level.ts'))).toContain(
      'export namespace DraftParams { export type DraftParamsNonStreaming = TopLevelAPI.DraftParamsNonStreaming;',
    );
    expect(compileStrictly(files, temporaryDirectory, packageName)).toEqual({
      status: 0,
      output: '',
    });
  });

  it('puts the mode aliases first in the one namespace that holds the params nested types, which compiles under strict', async () => {
    const model = await buildModel([
      '      thread: { endpoint: post /threads, streaming: { param_discriminator: stream } }',
    ]);
    const files = await typeScriptWriter.write(model, context);
    const resource = squash(contentOf(files, resourcePath));

    expect(resource.split('export namespace MessageThreadParams {')).toHaveLength(2);
    expect(resource).toContain(
      'export namespace MessageThreadParams { export type MessageThreadParamsNonStreaming = MessagesAPI.MessageThreadParamsNonStreaming; export type MessageThreadParamsStreaming = MessagesAPI.MessageThreadParamsStreaming; export interface Meta {',
    );
    expect(compileStrictly(files, temporaryDirectory, packageName)).toEqual({
      status: 0,
      output: '',
    });
  });

  it("keeps <Base>Base in the resource's own directory index, a choice (UNCONFIRMED: AN's messages/index.ts lists it, Beta's does not)", async () => {
    const model = await buildModel(writtenMethods, [
      '    subresources:',
      '      drafts:',
      '        methods:',
      '          create: post /drafts',
    ]);
    const files = await typeScriptWriter.write(model, context);

    expect(contentOf(files, 'src/resources/messages/index.ts')).toContain(
      'type MessageCreateParamsBase,',
    );
    expect(contentOf(files, 'src/resources/index.ts')).not.toContain('MessageCreateParamsBase');
  });

  it('hypeman-ts-22f83f9d SnapshotSchedule2: a dual-mode file whose model is named like its sub-resource class imports its own module once, and compiles', async () => {
    const model = await buildModel(writtenMethods, [
      '    models: { drafts: Message }',
      '    subresources:',
      '      drafts:',
      '        methods:',
      '          create: post /drafts',
    ]);
    const files = await typeScriptWriter.write(model, context);

    const resource = contentOf(files, 'src/resources/messages/messages.ts');
    expect(resource).toContain('MessagesAPI.Drafts');
    expect(resource.split('import * as MessagesAPI from')).toHaveLength(2);
    expect(compileStrictly(files, temporaryDirectory, packageName)).toEqual({
      status: 0,
      output: '',
    });
  });

  it('an always-streaming method returns APIPromise<Stream<E>>', async () => {
    const resource = await writeResource(writtenMethods);

    expect(resource).toContain('events(options?: RequestOptions): APIPromise<Stream<Event>> {');
    expect(resource).toContain(
      "return this._client.get('/events', { ...options, headers: buildHeaders([{ Accept: 'text/event-stream' }, options?.headers]), stream: true });",
    );
  });

  it('a text/event-stream response with no streaming block always streams, its string event named as the response (H5)', async () => {
    // hypeman-ts `instances.logs` and `builds.events` have no block (kernel-hypeman-9f6b1712
    // stainless.yml:98): `query: InstanceLogsParams | undefined = {}`, `APIPromise<Stream<InstanceLogsResponse>>`,
    // `stream: true`, `InstanceLogsResponse = string`; api.md `logs(id, { ...params }) -> string` and
    // `events(id, { ...params }) -> BuildEvent` (src/resources/instances/instances.ts:128-139,790,
    // src/resources/builds.ts:50-61, api.md:48,58,197@22f83f9d).
    const model = await buildModel(['      logs: get /logs', '      watch: get /events']);
    const resource = squash(contentOf(await typeScriptWriter.write(model, context), resourcePath));
    const [messages] = model.resources;
    const logs = messages?.methods.find(({ name }) => name === 'logs');
    const watch = messages?.methods.find(({ name }) => name === 'watch');
    if (logs === undefined || watch === undefined) {
      throw new Error('the logs and watch methods were not bound');
    }
    const owner = { clientPath: 'client.messages', filePath: resourcePath };
    const { languageProfile } = typeScriptWriter;

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    expect(resource).toContain(
      'logs(query: MessageLogsParams | undefined = {}, options?: RequestOptions): APIPromise<Stream<MessageLogsResponse>> {',
    );
    expect(resource).toContain(
      "return this._client.get('/logs', { query, ...options, headers: buildHeaders([{ Accept: 'text/event-stream' }, options?.headers]), stream: true });",
    );
    expect(resource).toContain('export type MessageLogsResponse = string;');
    expect(resource).toContain('watch(options?: RequestOptions): APIPromise<Stream<Event>> {');
    expect(resource).not.toContain('__binaryResponse');
    expect(languageProfile.findWrittenStreaming(logs)?.eventTypeName).toBe('MessageLogsResponse');
    expect(languageProfile.renderApiMdMethodLine(logs, owner, model)).toBe(
      `- <code title="get /logs">client.messages.<a href="./${resourcePath}">logs</a>({ ...params }) -> string</code>`,
    );
    expect(languageProfile.renderApiMdMethodLine(watch, owner, model)).toBe(
      `- <code title="get /events">client.messages.<a href="./${resourcePath}">watch</a>() -> Event</code>`,
    );
  });

  it('results writes JSONLDecoder through _thenUnwrap', async () => {
    const resource = await writeResource(writtenMethods);

    expect(resource).toContain(
      'results(options?: RequestOptions): APIPromise<JSONLDecoder<Event>> {',
    );
    expect(resource).toContain(
      "return this._client .get('/results', { ...options, headers: buildHeaders([{ Accept: 'application/x-jsonl' }, options?.headers]), stream: true, __binaryResponse: true }) ._thenUnwrap((_, props) => JSONLDecoder.fromResponse(props.response, props.controller));",
    );
    expect(resource).toContain("import { JSONLDecoder } from '../internal/decoders/jsonl';");
  });

  it('a configured JSON Lines stream goes through the line handlers of Stream.fromReadableStream (M2-Q41)', async () => {
    const resource = await writeResource(writtenMethods);

    expect(resource).toContain('tail(options?: RequestOptions): APIPromise<Stream<Event>> {');
    expect(resource).toContain(
      '._thenUnwrap((_, props) => Stream.fromReadableStream(props.response.body, props.controller));',
    );
  });

  it('a dual-mode fixture compiles under strict, with its tests and a $client stream', async () => {
    const model = await buildModel(writtenMethods, [
      '  $client:',
      '    methods:',
      '      tail_events: { endpoint: get /events, streaming: { param_discriminator: null } }',
    ]);
    const files = await typeScriptWriter.write(model, context);

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    expect(squash(contentOf(files, 'src/client.ts'))).toContain(
      'tailEvents(options?: RequestOptions): APIPromise<Stream<Event>> {',
    );
    expect(compileStrictly(files, temporaryDirectory, packageName)).toEqual({
      status: 0,
      output: '',
    });
  });

  it('a dual-mode method with no required field takes its params argument, and its tests pass {}', async () => {
    const model = await buildModel([
      '      draft: { endpoint: post /drafts, streaming: { param_discriminator: stream } }',
    ]);
    const files = await typeScriptWriter.write(model, context);

    expect(squash(contentOf(files, resourcePath))).toContain(
      'draft(body: MessageDraftParams, options?: RequestOptions): APIPromise<Message> | APIPromise<Stream<Event>> {',
    );
    expect(squash(contentOf(files, 'tests/api-resources/messages.test.ts'))).toContain(
      'client.messages.draft({})',
    );
    expect(compileStrictly(files, temporaryDirectory, packageName)).toEqual({
      status: 0,
      output: '',
    });
  });

  it('a spec-required discriminator is still optional in <Base>Base, so the split types compile (I1)', async () => {
    const model = await buildModel([
      '      ask: { endpoint: post /required, streaming: { param_discriminator: stream } }',
    ]);
    const files = await typeScriptWriter.write(model, context);

    expect(squash(contentOf(files, resourcePath))).toContain(
      'export interface MessageAskParamsBase { model: string; stream?: boolean; }',
    );
    expect(compileStrictly(files, temporaryDirectory, packageName)).toEqual({
      status: 0,
      output: '',
    });
  });

  it('a dual-mode test sends the discriminator false, the non-streaming overload (UNCONFIRMED)', async () => {
    const files = await typeScriptWriter.write(await buildModel(writtenMethods), context);

    expect(squash(contentOf(files, 'tests/api-resources/messages.test.ts'))).toContain(
      "client.messages.create({ model: 'model', stream: false })",
    );
  });

  it('a skipped stream test keeps its call, so the SDK compile still checks it', async () => {
    const files = await typeScriptWriter.write(await buildModel(writtenMethods), context);

    expect(squash(contentOf(files, 'tests/api-resources/messages.test.ts'))).toContain(
      "test.skip('results: only required params', async () => { await client.messages.results(); });",
    );
  });

  it('a stream whose streaming skips TypeScript is written as its unread binary response', async () => {
    const resource = await writeResource([
      '      events: { endpoint: get /events, streaming: { param_discriminator: null, skip: [node] } }',
    ]);

    expect(resource).toContain('events(options?: RequestOptions): APIPromise<Response> {');
    expect(resource).toContain(
      "{ ...options, headers: buildHeaders([{ Accept: 'text/event-stream' }, options?.headers]), __binaryResponse: true }",
    );
  });
});

describe('streaming methods TypeScript refuses (F14, P1)', () => {
  it('a dual-mode method whose only response is a stream has no non-streaming result', async () => {
    const model = await buildModel([
      '      chat: { endpoint: post /chats, streaming: { param_discriminator: stream } }',
    ]);

    expect(
      requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.streamingMethodShape,
      ),
    ).toEqual({
      kind: UnwritableShapeKind.streamingMethodShape,
      specPointer: '/paths/~1chats/post',
      configKeyPath: null,
      owner: 'F14 (phase 2)',
      description:
        'method messages.chat: dual-mode stream whose non-streaming response is not JSON (sse)',
      subject: 'messages.chat',
      userPhrase: 'this form of streaming method is not supported',
    });
  });

  it('a dual-mode JSON Lines stream is refused', async () => {
    const model = await buildModel([
      '      chat: { endpoint: post /chats, streaming: { type: jsonl, param_discriminator: stream } }',
    ]);

    expect(
      typeScriptWriter
        .findUnwritableShapes(model)
        .filter(({ kind }) => kind === UnwritableShapeKind.streamingMethodShape)
        .map(({ description }) => description),
    ).toContain('method messages.chat: dual-mode JSON Lines stream');
  });

  it('a param_discriminator that is no params field is refused', async () => {
    const model = await buildModel([
      '      create: { endpoint: post /messages, streaming: { param_discriminator: nope } }',
    ]);

    expect(
      requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.streamingMethodShape,
      ).description,
    ).toBe('method messages.create: param_discriminator nope is not a params field');
  });

  it('a configured JSON Lines stream whose line loop has no yield is refused (I2)', async () => {
    const model = await buildModel(
      [
        '      tail: { endpoint: get /tail, streaming: { type: jsonl, param_discriminator: null } }',
      ],
      ['streaming:', '  on_event:', '    - { event_type: message, handle: yield }'],
    );

    expect(
      requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.streamingMethodShape,
      ).description,
    ).toBe('method messages.tail: JSON Lines stream with no handler that yields a line');
  });

  it('a param_discriminator that is not a boolean is refused', async () => {
    const model = await buildModel([
      '      mode: { endpoint: post /modes, streaming: { param_discriminator: mode } }',
    ]);

    expect(
      requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.streamingMethodShape,
      ).description,
    ).toBe('method messages.mode: param_discriminator mode is not a boolean');
  });

  it('a paginated stream and a dual-mode stream unwrapped from an envelope are refused', async () => {
    const model = await buildModel(writtenMethods);
    const changed: ISdkModel = {
      ...model,
      resources: model.resources.map((resource) => ({
        ...resource,
        methods: resource.methods.map((method) => {
          if (method.name === 'create') {
            return { ...method, responseEnvelopeProperty: 'data' };
          }
          return method.name === 'events'
            ? {
                ...method,
                pagination: {
                  schemeName: 'cursor',
                  itemType: {
                    kind: TypeReferenceKind.model,
                    name: 'Event',
                    isNullable: false,
                    isEmptyObject: false,
                  },
                  itemName: 'Event',
                  hasPageAlias: false,
                },
              }
            : method;
        }),
      })),
    };
    const descriptions = typeScriptWriter
      .findUnwritableShapes(changed)
      .filter(({ kind }) => kind === UnwritableShapeKind.streamingMethodShape)
      .map(({ description }) => description);

    expect(descriptions).toEqual([
      'method messages.create: dual-mode stream whose non-streaming response is unwrapped from an envelope',
      'method messages.events: paginated streaming method',
    ]);
  });

  it('the same method without a streaming block is written as plain JSON, and nothing is refused', async () => {
    const model = await buildModel(['      create: post /messages']);

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
  });
});
