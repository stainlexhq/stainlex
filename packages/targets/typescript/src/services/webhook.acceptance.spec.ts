import { createHmac } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import {
  ConformanceCallShape,
  type IConformanceMethodName,
  type IOutputFile,
  UnwritableShapeKind,
} from '@stainlex/writer-kit';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { createTypescriptModule } from '../typescript.module.js';
import { importGeneratedClient } from './stub-server.spec-support.js';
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

/**
 * `@stainlex/conformance`'s built-fixtures directory, gitignored. An SDK written below it resolves
 * `standardwebhooks` from that package's pinned devDependency (D78), as a conformance fixture does.
 */
const conformanceFixturesDirectory = fileURLToPath(
  new URL('../../../../conformance/.fixtures/', import.meta.url),
);

/** The vendored Standard Webhooks vectors, with their source and licence (MB-16). */
const vectorsPath = fileURLToPath(
  new URL(
    '../../../../../test/fixtures/target-typescript/webhooks/vendor/standard-webhooks-vectors.json',
    import.meta.url,
  ),
);

/** One vendored Standard Webhooks vector. */
interface IStandardWebhooksVector {
  secret: string;
  id: string;
  timestamp: number;
  payload: string;
  signature: string;
}

/** The vendored vectors file. */
interface IStandardWebhooksVectorsFile {
  source: string;
  licence: string;
  vectors: IStandardWebhooksVector[];
}

/** The three methods of the `webhooks` resource: base64 key, utf-8 key and unverified (task 81). */
const defaultMethodLines = [
  '      unwrap: { type: webhook_unwrap, discriminator: type, webhook_key_opt: webhook_secret }',
  '      unwrap_raw: { type: webhook_unwrap, discriminator: type, webhook_key_opt: { name: webhook_raw_secret, encoding: utf-8 } }',
  '      unsafe_unwrap: { type: webhook_unwrap, discriminator: type, webhook_key_opt: null }',
];

/** The 3.1 spec: one HTTP endpoint, and the `card.created` and `card.updated` webhooks. */
const specYaml = [
  'openapi: 3.1.0',
  'info: { title: Acme API, version: 1.0.0 }',
  'paths:',
  '  /health:',
  '    get:',
  "      responses: { '200': { description: OK } }",
  'webhooks:',
  ...['cardCreated', 'cardUpdated'].flatMap((name) => [
    `  ${name}:`,
    '    post:',
    '      requestBody:',
    `        content: { application/json: { schema: { $ref: '#/components/schemas/${name}Event' } } }`,
    "      responses: { '200': { description: OK } }",
  ]),
  'components:',
  '  schemas:',
  ...['cardCreated', 'cardUpdated'].flatMap((name) => [
    `    ${name}Event:`,
    '      type: object',
    '      required: [type, id]',
    `      properties: { type: { const: ${name === 'cardCreated' ? 'card.created' : 'card.updated'} }, id: { type: string } }`,
  ]),
  '',
].join('\n');

/** What one variant of the webhooks SDK is made of. */
interface IWebhookSdkVariant {
  /** The method lines under `resources.webhooks.methods`. */
  methodLines?: readonly string[];
  /** Lines under `resources.webhooks`, after its methods, such as `models`. */
  webhooksLines?: readonly string[];
}

/** The client a generated webhooks SDK exports, as far as these tests call it. */
interface IGeneratedWebhooks {
  unwrap(body: string, options?: IGeneratedUnwrapOptions): IGeneratedEvent;
  unwrapRaw(body: string, options?: IGeneratedUnwrapOptions): IGeneratedEvent;
  unsafeUnwrap(body: string): IGeneratedEvent;
}

/** The per-call options of a verified method (OD-12: `secret`, as lithic). */
interface IGeneratedUnwrapOptions {
  headers?: Record<string, string> | null;
  secret?: string | null;
}

/** A parsed event, as far as these tests read it. */
interface IGeneratedEvent {
  type?: string;
  test?: number;
}

/** The generated client instance. */
interface IGeneratedClient {
  webhooks: IGeneratedWebhooks;
}

/** The generated client's construction options these tests set. */
interface IGeneratedClientOptions {
  webhookSecret?: string | null;
  webhookRawSecret?: string | null;
}

/** The generated client class. */
type GeneratedClientClass = new (options?: IGeneratedClientOptions) => IGeneratedClient;

/** The generated `src/client.ts` module. */
type GeneratedClientModule = Record<string, GeneratedClientClass | undefined>;

mkdirSync(conformanceFixturesDirectory, { recursive: true });
const temporaryDirectory = mkdtempSync(join(conformanceFixturesDirectory, 'webhook-spec-'));

/**
 * Builds the SDK model of a config whose `webhooks` resource has webhook-unwrap methods.
 *
 * @param variant - the method lines and the extra resource lines.
 * @returns the SDK model.
 */
async function buildModel(variant: IWebhookSdkVariant = {}): Promise<ISdkModel> {
  const directory = mkdtempSync(join(temporaryDirectory, 'build-'));
  const specPath = join(directory, 'openapi.yml');
  const configPath = join(directory, 'stainless.yml');
  writeFileSync(specPath, specYaml);
  writeFileSync(
    configPath,
    [
      'organization: { name: acme }',
      'environments: { production: https://api.acme.example }',
      'client_settings:',
      '  opts:',
      '    webhook_secret: { type: string, nullable: true, read_env: ACME_WEBHOOK_SECRET }',
      '    webhook_raw_secret: { type: string, nullable: true, read_env: ACME_WEBHOOK_RAW_SECRET }',
      '    retries_hint: { type: integer, nullable: true }',
      'targets:',
      '  typescript: { package_name: acme }',
      'resources:',
      '  $client:',
      '    methods:',
      '      health: get /health',
      '  webhooks:',
      '    methods:',
      ...(variant.methodLines ?? defaultMethodLines),
      ...(variant.webhooksLines ?? []),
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
    throw new Error('the webhooks spec did not load');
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

/** Builds and writes one variant of the webhooks SDK. */
async function writeSdk(variant: IWebhookSdkVariant = {}): Promise<readonly IOutputFile[]> {
  return typeScriptWriter.write(await buildModel(variant), context);
}

/** Finds one written file's content. */
function contentOf(files: readonly IOutputFile[], path: string): string {
  const file = files.find((candidate) => candidate.path === path);
  if (file === undefined) {
    throw new Error(`${path} was not written`);
  }
  return file.content;
}

/** Imports the generated `Acme` client class of a written SDK. */
async function importAcme(files: readonly IOutputFile[]): Promise<GeneratedClientClass> {
  const generated = await importGeneratedClient<GeneratedClientModule>(files, temporaryDirectory);
  const clientClass = generated.Acme;
  if (clientClass === undefined) {
    throw new Error('src/client.ts exports no Acme');
  }
  return clientClass;
}

/** The Standard Webhooks headers of a signed webhook. */
function toHeaders(id: string, timestamp: number, signature: string): Record<string, string> {
  return {
    'webhook-id': id,
    'webhook-timestamp': String(timestamp),
    'webhook-signature': signature,
  };
}

/**
 * Signs a body with a key's raw bytes, as a utf-8 (`format: 'raw'`) key is used. Synthetic: computed
 * here with `node:crypto`, not a vendored vector.
 */
function signWithRawKey(key: string, id: string, timestamp: number, body: string): string {
  return `v1,${createHmac('sha256', Buffer.from(key, 'utf8'))
    .update(`${id}.${String(timestamp)}.${body}`)
    .digest('base64')}`;
}

let acme: GeneratedClientClass;
const vectorsFile = JSON.parse(readFileSync(vectorsPath, 'utf8')) as IStandardWebhooksVectorsFile;

beforeAll(async () => {
  acme = await importAcme(await writeSdk());
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

describe('the TypeScript webhook-unwrap methods (F17, MB-12, OD-12)', () => {
  it('the vectors file names its source and licence', () => {
    expect(vectorsFile.source).toContain('standard-webhooks');
    expect(vectorsFile.licence).toContain('MIT');
    expect(vectorsFile.vectors.length).toBeGreaterThan(0);
  });

  it('unwrap verifies each vendored vector', () => {
    for (const vector of vectorsFile.vectors) {
      vi.useFakeTimers();
      vi.setSystemTime(vector.timestamp * 1000);
      const client = new acme({ webhookSecret: vector.secret });
      const headers = toHeaders(vector.id, vector.timestamp, vector.signature);

      expect(client.webhooks.unwrap(vector.payload, { headers })).toEqual(
        JSON.parse(vector.payload),
      );
      expect(() => client.webhooks.unwrap(`${vector.payload} `, { headers })).toThrow(/signature/i);
    }
  });

  it('a per-call secret wins over the client option', () => {
    const [vector] = vectorsFile.vectors;
    if (vector === undefined) {
      throw new Error('no vector');
    }
    vi.useFakeTimers();
    vi.setSystemTime(vector.timestamp * 1000);
    const client = new acme({ webhookSecret: 'whsec_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
    const headers = toHeaders(vector.id, vector.timestamp, vector.signature);

    expect(client.webhooks.unwrap(vector.payload, { headers, secret: vector.secret })).toEqual(
      JSON.parse(vector.payload),
    );
  });

  it('a verified method requires headers, in its type and at run time, and never skips verification (OD-34)', async () => {
    const resourceFile = contentOf(await writeSdk(), 'src/resources/webhooks.ts');
    const client = new acme({ webhookSecret: 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw' });
    const body = '{"type":"card.created","id":"c_1"}';

    expect(resourceFile).toContain(
      'options: { headers: Record<string, string>; secret?: string | null }',
    );
    expect(resourceFile).not.toContain('headers?: Record<string, string>');
    expect(() => client.webhooks.unwrap(body)).toThrow(/headers/);
    expect(() => client.webhooks.unwrap(body, {})).toThrow(/headers/);
    expect(() => client.webhooks.unwrapRaw(body)).toThrow(/headers/);
  });

  it('headers: null is the missing-headers error, not a TypeError (review minor 3)', () => {
    const client = new acme({ webhookSecret: 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw' });

    expect(() => client.webhooks.unwrap('{}', { headers: null })).toThrow(
      /No webhook headers to verify with/,
    );
  });

  it('an explicit per-call secret null throws even when the client has a key', () => {
    const client = new acme({ webhookSecret: 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw' });
    const headers = toHeaders('msg_1', 1, 'v1,AAAA');

    expect(() => client.webhooks.unwrap('{}', { headers, secret: null })).toThrow(
      /ACME_WEBHOOK_SECRET/,
    );
  });

  it('a wrong client key rejects a vector, and a verified unknown event still parses (F19)', () => {
    const [vector] = vectorsFile.vectors;
    if (vector === undefined) {
      throw new Error('no vector');
    }
    vi.useFakeTimers();
    vi.setSystemTime(vector.timestamp * 1000);
    const headers = toHeaders(vector.id, vector.timestamp, vector.signature);
    const wrongKeyClient = new acme({ webhookSecret: 'whsec_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
    const rightKeyClient = new acme({ webhookSecret: vector.secret });

    expect(() => wrongKeyClient.webhooks.unwrap(vector.payload, { headers })).toThrow(/signature/i);
    expect(rightKeyClient.webhooks.unwrap(vector.payload, { headers })).toEqual({
      test: 2432232314,
    });
  });

  it('the name map has a webhookUnwrap entry per method: body, then {headers, secret} when verified (task 66)', async () => {
    const nameMap = typeScriptConformanceDriver.buildNameMap(await buildModel());
    const webhookEntry = (
      neutral: string,
      memberName: string,
      isVerified: boolean,
    ): IConformanceMethodName => ({
      neutral,
      memberPath: ['webhooks', memberName],
      positionalArguments: ['body'],
      hasParamsArgument: isVerified,
      callShape: ConformanceCallShape.webhookUnwrap,
      hasRequestOptionsArgument: false,
      webSocketEntry: null,
      browserWebSocketEntry: null,
    });

    expect(nameMap.methods.filter(({ neutral }) => neutral.startsWith('webhooks.'))).toEqual([
      webhookEntry('webhooks.unwrap', 'unwrap', true),
      webhookEntry('webhooks.unwrap_raw', 'unwrapRaw', true),
      webhookEntry('webhooks.unsafe_unwrap', 'unsafeUnwrap', false),
    ]);
  });

  it('unsafe_unwrap has one parameter', async () => {
    const resourceFile = contentOf(await writeSdk(), 'src/resources/webhooks.ts');
    const client = new acme();

    expect(resourceFile).toContain('unsafeUnwrap(body: string): WebhooksUnsafeUnwrapEvent {');
    expect(resourceFile).toMatch(/skips verification|does not verify/);
    expect(client.webhooks.unsafeUnwrap('{"type":"card.created","id":"c_1"}')).toEqual({
      type: 'card.created',
      id: 'c_1',
    });
  });

  it('no key throws an Error naming ACME_WEBHOOK_SECRET (OD-12: a plain Error, as lithic)', () => {
    const client = new acme({ webhookSecret: null });
    const headers = toHeaders('msg_1', 1, 'v1,AAAA');

    expect(() => client.webhooks.unwrap('{}', { headers })).toThrow(/ACME_WEBHOOK_SECRET/);
    expect(() => client.webhooks.unwrap('{}', { headers })).toThrow(/webhookSecret/);
  });

  it('utf-8 encoding writes format raw, and a raw key verifies', async () => {
    const resourceFile = contentOf(await writeSdk(), 'src/resources/webhooks.ts');
    const timestamp = 1_700_000_000;
    const body = '{"type":"card.updated","id":"c_2"}';
    vi.useFakeTimers();
    vi.setSystemTime(timestamp * 1000);
    const client = new acme({ webhookRawSecret: 'plain-text-key' });
    const headers = toHeaders(
      'msg_2',
      timestamp,
      signWithRawKey('plain-text-key', 'msg_2', timestamp, body),
    );

    expect(resourceFile).toContain(
      "new Webhook(new TextEncoder().encode(secret), { format: 'raw' })",
    );
    expect(resourceFile).toContain('new Webhook(secret).verify(body, headers);');
    expect(client.webhooks.unwrapRaw(body, { headers })).toEqual({
      type: 'card.updated',
      id: 'c_2',
    });
  });

  it('a utf-8 key with non-ASCII characters is used as its UTF-8 bytes (review I1)', () => {
    const timestamp = 1_700_000_000;
    const body = '{"type":"card.updated","id":"c_4"}';
    const key = 'clé-ü-secret';
    vi.useFakeTimers();
    vi.setSystemTime(timestamp * 1000);
    const client = new acme({ webhookRawSecret: key });
    const headers = toHeaders('msg_4', timestamp, signWithRawKey(key, 'msg_4', timestamp, body));

    expect(client.webhooks.unwrapRaw(body, { headers })).toEqual({
      type: 'card.updated',
      id: 'c_4',
    });
  });

  it('an unknown discriminator value still parses (F19)', () => {
    const client = new acme();

    expect(client.webhooks.unsafeUnwrap('{"type":"card.frozen","id":"c_3"}')).toEqual({
      type: 'card.frozen',
      id: 'c_3',
    });
  });

  it('declares each method event union and imports Webhook only where a method verifies', async () => {
    const files = await writeSdk();
    const resourceFile = contentOf(files, 'src/resources/webhooks.ts');
    const unverifiedOnly = contentOf(
      await writeSdk({ methodLines: [defaultMethodLines[2] ?? ''] }),
      'src/resources/webhooks.ts',
    );

    expect(resourceFile).toContain("import { Webhook } from 'standardwebhooks';");
    expect(resourceFile).toMatch(
      /export type WebhooksUnwrapEvent =\s*\{ type: 'card\.created'; id: string \}\s*\|\s*\{ type: 'card\.updated'; id: string \};/,
    );
    expect(resourceFile).toContain('export type WebhooksUnsafeUnwrapEvent');
    expect(unverifiedOnly).not.toContain('standardwebhooks');
  });

  it('the SDK compiles strictly with standardwebhooks resolved from @stainlex/conformance', async () => {
    const parentDirectory = mkdtempSync(join(temporaryDirectory, 'compile-'));
    const outcome = compileStrictly(await writeSdk(), parentDirectory, 'acme');

    expect(outcome.output).toBe('');
    expect(outcome.status).toBe(0);
  });

  it('a model named Webhook does not collide with the library class: the import is a namespace then', async () => {
    const files = await writeSdk({
      webhooksLines: ['    models:', "      webhook: '#/components/schemas/cardCreatedEvent'"],
    });
    const resourceFile = contentOf(files, 'src/resources/webhooks.ts');
    const outcome = compileStrictly(
      files,
      mkdtempSync(join(temporaryDirectory, 'compile-')),
      'acme',
    );

    expect(resourceFile).toContain("import * as standardwebhooks from 'standardwebhooks';");
    expect(resourceFile).toContain('new standardwebhooks.Webhook(secret).verify(body, headers);');
    expect(resourceFile).toContain('export interface Webhook');
    expect(outcome.output).toBe('');
    expect(outcome.status).toBe(0);
  });
});

describe('what TypeScript refuses about a webhook-unwrap method (F17, P1 writer rule)', () => {
  it('a webhook-unwrap method raises no Unsupported shape for TypeScript', async () => {
    expect(typeScriptWriter.findUnwritableShapes(await buildModel())).toEqual([]);
  });

  it('a method skipped for TypeScript is not written', async () => {
    const files = await writeSdk({
      methodLines: [
        '      unwrap: { type: webhook_unwrap, webhook_key_opt: webhook_secret, skip: [typescript] }',
      ],
    });

    expect(contentOf(files, 'src/resources/webhooks.ts')).not.toMatch(/unwrap|standardwebhooks/);
  });

  it('a key option that is not a string is refused', async () => {
    const model = await buildModel({
      methodLines: ['      unwrap: { type: webhook_unwrap, webhook_key_opt: retries_hint }'],
    });

    expect(
      requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.webhookKeyOptionType,
      ),
    ).toEqual({
      kind: UnwritableShapeKind.webhookKeyOptionType,
      specPointer: null,
      configKeyPath: 'resources.webhooks.methods.unwrap',
      owner: 'F17 (phase 2)',
      description:
        'webhook method webhooks.unwrap: its key option retries_hint is not a string, which standardwebhooks needs',
      userPhrase: 'a webhook key option must be a string',
    });
  });

  it('an event type name another type already has is refused', async () => {
    const model = await buildModel({
      webhooksLines: [
        '    models:',
        "      webhooks_unwrap_event: '#/components/schemas/cardCreatedEvent'",
      ],
    });

    expect(
      requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.webhookEventTypeNameClash,
      ),
    ).toEqual({
      kind: UnwritableShapeKind.webhookEventTypeNameClash,
      specPointer: null,
      configKeyPath: 'resources.webhooks.methods.unwrap',
      owner: 'F17 (phase 2)',
      description:
        'webhook method webhooks.unwrap: its event type name WebhooksUnwrapEvent is a name another type already has',
      userPhrase: 'a webhook event type name is already taken by another type',
    });
  });
});
