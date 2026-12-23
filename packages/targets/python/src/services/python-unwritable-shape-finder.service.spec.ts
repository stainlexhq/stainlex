import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  HttpMethod,
  type IMethodModel,
  type IModelDefinition,
  type IResourceModel,
  type ISdkModel,
  OptionTransportLocation,
  ParameterLocation,
  PrimitiveKind,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { UnwritableShapeKind } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildConformanceFixtureModel, buildFixtureModel } from '../../test/fixture-model.js';
import {
  createTestPythonModule,
  skeletonFixtureDirectory,
  withPythonPackage,
} from './python-fixture.spec-support.js';

/** The writer's sub-resource fixture (task 475). */
const subresourcesFixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/target-python/subresources/', import.meta.url),
);

/** The full conformance `client-core` fixture, which the skeleton cannot write. */
const clientCoreDirectory = fileURLToPath(
  new URL('../../../../conformance/fixtures/client-core/', import.meta.url),
);

/** An integer, a response type no pinned Python SDK writes as a method's response (task 436). */
const integerType = {
  kind: TypeReferenceKind.primitive,
  primitive: PrimitiveKind.integer,
  format: null,
  constraints: null,
  isNullable: false,
  isRecursionCut: false,
} as const;

/** The conformance fixtures, one SDK each. */
const conformanceFixturesDirectory = fileURLToPath(
  new URL('../../../../conformance/fixtures/', import.meta.url),
);

/**
 * What the writer refuses of each conformance fixture SDK today (task 417), exactly: a new refusal
 * or a lost one fails. Each is tagged by why it stands:
 * - 416: the webhook and WebSocket shapes task 416 refused, which design §5 re-owns (phase 3);
 * - finding: a shape M5a does not write that design §5 does not re-own, reported in the task 417
 *   report and kept refused rather than widened (P1);
 * - task 434: a pagination scheme no pinned Python SDK shows a page for, re-owned on F22 with its
 *   reason (ruling ON-65) and listed for gate 425 as a `notWritten` exception. Its methods are
 *   written; the scheme alone refuses the SDK;
 * - task 437: a server-sent event stream no param switches on, which no pinned Python SDK shows,
 *   re-owned on F22 the same way. JSON Lines methods are written;
 * - task 436: a header parameter and an `x-stainless-const` value, which no pinned Python SDK shows,
 *   re-owned on F22 the same way.
 */
const refusalsByFixture: Readonly<Record<string, readonly string[]>> = {
  auth: [],
  'auth-legacy': [],
  'auth-oauth': [],
  'auth-shared-header': [
    // finding
    'security scheme SecondAuth: it writes the authorization header another scheme writes',
  ],
  basic: [],
  browser: [],
  'browser-dangerous-allow': [],
  'client-core': [
    // finding, every one; task 435 re-owns the first four on F22, no pinned Python SDK shows them
    'the client: server variables',
    'client option acme_version: a default value',
    'client option region: a server variable',
    'client option region: a default value',
  ],
  // task 425: client-core without its server variable and option defaults
  'client-core-static': [],
  'client-quiet': [
    // finding, every one; task 435 re-owns the first four on F22, no pinned Python SDK shows them
    'the client: server variables',
    'client option acme_version: a default value',
    'client option region: a server variable',
    'client option region: a default value',
  ],
  // task 425: client-quiet without its server variable and option defaults
  'client-quiet-static': [],
  pagination: [
    // task 434: no pinned Python SDK shows the page, re-owned on F22 for gate 425's notWritten list
    'pagination scheme link_page: the cursor_url kind, which no observed page covers',
    'pagination scheme offset_page: the offset kind, which no observed page covers',
    'pagination scheme numbered_page: a cursor without its page_number_param or current_page_number_field',
    'pagination scheme single_page: response field items is the whole body',
    'pagination scheme continuing_page: continue_on_empty_items, which no observed page overrides',
  ],
  parameters: [
    // M18 tasks 1330 and 1331's fixture: a header parameter, re-owned on F22 (task 436)
    'method pets.delete: parameter api_key: a header parameter',
    // M18 task 1335: a raw body beside a query parameter, which Python sends whole (F22's refusal)
    'method pets.upload_image: a body sent whole',
  ],
  // task 1336: the offset scheme of `pagination` alone; no pinned Python SDK shows its page yet
  'pagination-offset': [
    'pagination scheme offset_page: the offset kind, which no observed page covers',
  ],
  // task 425: pagination with only its cursor schemes
  'pagination-cursor': [],
  'pagination-single': [],
  serialisation: [
    // task 436: no pinned Python SDK shows either, re-owned on F22 for gate 425's notWritten list
    'method items.issue: an x-stainless-const value',
    // task 425: no pinned Python SDK shows a sent default, re-owned on F22 like the rest
    'method items.count_default: parameter limit: a default sent by x-stainless-useDefault, which no pinned Python SDK shows',
    'method items.trace: parameter x-trace-id: a header parameter',
  ],
  'serialisation-repeat-dots': [
    // task 436: no pinned Python SDK shows either, re-owned on F22 for gate 425's notWritten list
    'method items.issue: an x-stainless-const value',
    // task 425: no pinned Python SDK shows a sent default, re-owned on F22 like the rest
    'method items.count_default: parameter limit: a default sent by x-stainless-useDefault, which no pinned Python SDK shows',
    'method items.trace: parameter x-trace-id: a header parameter',
  ],
  // task 425: serialisation without its constant, sent default and header parameter
  'serialisation-plain': [],
  'serialisation-plain-repeat-dots': [],
  streaming: [],
  'streaming-default': [
    // task 437: no pinned Python SDK shows the stream, re-owned on F22 for gate 425's notWritten list
    'method events.tail: a stream no param switches on, which no pinned Python SDK shows',
  ],
  // task 437: no pinned Python SDK shows the stream, re-owned on F22 for gate 425's notWritten list
  'streaming-handlers': [
    'method events.stream: a stream no param switches on, which no pinned Python SDK shows',
  ],
  // task 425: streaming-default with only its JSON Lines method
  'streaming-jsonl': [],
  uploads: [
    // finding
    'method forms.submit: a formUrlEncoded request body, which no pinned Python SDK shows',
  ],
  'uploads-repeat': [
    // finding
    'method forms.submit: a formUrlEncoded request body, which no pinned Python SDK shows',
  ],
  // task 425: uploads without its form body
  'uploads-files': [],
  'uploads-files-repeat': [],
  webhooks: [
    // 416
    'resource webhooks: more than one webhook-unwrap method',
    'resource webhooks: targets.python.options.standardwebhooks_extra_name is not set, and its default is UNCONFIRMED',
  ],
  websocket: [
    // 416
    'websocket method realtime.connect: not written yet, no observed Python SDK is a generic instance',
  ],
  'websocket-header-key': [
    // 416
    'websocket method realtime.connect: not written yet, no observed Python SDK is a generic instance',
  ],
};

/** The fixtures whose refusals task 416 owns, each owned by phase 3. */
const phase3Fixtures: readonly string[] = ['webhooks', 'websocket', 'websocket-header-key'];

/** Lists the descriptions of the shapes the writer finds. */
function describeShapes(model: ISdkModel): string[] {
  return createTestPythonModule()
    .pythonWriter.inspect(model)
    .shapes.map(({ description }) => description);
}

/** The skeleton model with the cards resource's one method changed. */
function withMethod(model: ISdkModel, change: Partial<IMethodModel>): ISdkModel {
  const [cards] = model.resources;
  if (cards === undefined) {
    throw new Error('the skeleton fixture has a cards resource');
  }
  const methods = cards.methods.map((method) => ({ ...method, ...change }));
  return { ...model, resources: [{ ...cards, methods }] };
}

/** The skeleton model with its one model changed. */
function withModel(model: ISdkModel, change: Partial<IModelDefinition>): ISdkModel {
  return { ...model, models: model.models.map((definition) => ({ ...definition, ...change })) };
}

describe('PythonUnwritableShapeFinder', () => {
  let skeletonModel: ISdkModel;
  let clientCoreModel: ISdkModel;
  let scratchDirectory: string;

  beforeAll(async () => {
    skeletonModel = await buildFixtureModel(skeletonFixtureDirectory, ['python']);
    scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-python-scope-'));
    cpSync(clientCoreDirectory, scratchDirectory, { recursive: true });
    const configPath = join(scratchDirectory, 'stainless.yml');
    writeFileSync(
      configPath,
      readFileSync(configPath, 'utf8').replace(
        /targets:\n/,
        'targets:\n  python: { package_name: acme }\n',
      ),
    );
    clientCoreModel = await buildFixtureModel(scratchDirectory, ['python']);
  });

  afterAll(() => {
    rmSync(scratchDirectory, { recursive: true, force: true });
  });

  it('refuses everything of the full client-core fixture the writer does not write', () => {
    const shapes = createTestPythonModule().pythonWriter.inspect(clientCoreModel).shapes;

    expect(shapes.every(({ kind }) => kind === UnwritableShapeKind.notYetWritten)).toBe(true);
    expect(shapes.every(({ owner }) => owner === 'F22 (M5)')).toBe(true);
    expect(shapes.map(({ description }) => description)).toEqual(
      expect.arrayContaining([
        'the client: server variables',
        'client option acme_version: a default value',
        'client option region: a server variable',
      ]),
    );
  });

  it('locates a client setting at its config key and a method at its spec node', () => {
    const model = {
      ...clientCoreModel,
      resources: clientCoreModel.resources.map((resource) => ({
        ...resource,
        methods: resource.methods.map((method) =>
          method.name === 'list' ? { ...method, responseType: integerType } : method,
        ),
      })),
    };
    const shapes = createTestPythonModule().pythonWriter.inspect(model).shapes;
    const serverVariables = shapes.find(({ description }) =>
      description.endsWith('server variables'),
    );
    const list = shapes.find(({ description }) => description.startsWith('method cards.list'));

    expect(serverVariables).toMatchObject({
      configKeyPath: 'environments',
      specPointer: null,
    });
    expect(list?.specPointer).toBe('/paths/~1cards/get');
    expect(list?.configKeyPath).toBeNull();
  });

  it('refuses a model without a package name, alone, at targets.python', () => {
    const shapes = createTestPythonModule().pythonWriter.inspect({
      ...skeletonModel,
      pythonTarget: { target: 'python' },
    }).shapes;

    expect(shapes).toEqual([
      expect.objectContaining({
        description: 'the package: targets.python.package_name is not set',
        configKeyPath: 'targets.python',
      }),
    ]);
  });

  it('refuses a package name Python cannot import as it is', () => {
    expect(
      describeShapes({
        ...skeletonModel,
        pythonTarget: { target: 'python', packageName: 'acme-sdk' },
      }),
    ).toEqual(['package acme-sdk: a name that is no snake_case Python identifier']);
  });

  it('refuses a verb the resource base does not bind, an alias or a keyword name; writes the bound verbs (task 410)', () => {
    expect(describeShapes(withMethod(skeletonModel, { httpMethod: HttpMethod.head }))).toEqual([
      'method cards.retrieve: the HTTP verb head, which the resource base does not bind',
    ]);
    expect(describeShapes(withMethod(skeletonModel, { httpMethod: HttpMethod.delete }))).toEqual(
      [],
    );
    expect(describeShapes(withMethod(skeletonModel, { aliasOf: 'get' }))).toEqual([
      'method cards.retrieve: an alias',
    ]);
    expect(describeShapes(withMethod(skeletonModel, { name: 'import' }))).toEqual([
      'method cards.import: a name that is no snake_case Python identifier',
    ]);
  });

  it('no longer refuses "parameters other than string path parameters" (task 410): the method and params writers are run instead', () => {
    const [retrieve] = skeletonModel.resources[0]?.methods ?? [];
    const [cardId] = retrieve?.parameters ?? [];
    if (cardId === undefined) {
      throw new Error('cards.retrieve has a card_id parameter');
    }
    const traceHeader = {
      ...cardId,
      name: 'x_trace',
      wireName: 'X-Trace',
      location: ParameterLocation.header,
      isPositional: false,
    };

    expect(
      describeShapes(withMethod(skeletonModel, { parameters: [{ ...cardId, name: 'class' }] })),
    ).toEqual([
      'method cards.retrieve: parameter card_id: a name that is no snake_case Python identifier',
    ]);
    expect(
      describeShapes(withMethod(skeletonModel, { parameters: [cardId, traceHeader] })),
    ).toEqual(['method cards.retrieve: parameter X-Trace: a header parameter']);
    expect(
      describeShapes(
        withMethod(skeletonModel, {
          parameters: [
            cardId,
            { ...traceHeader, wireName: 'trace', name: 'trace', location: ParameterLocation.query },
          ],
          paramsTypeName: 'CardRetrieveParams',
        }),
      ),
    ).toEqual([]);
    expect(
      describeShapes(
        withMethod(skeletonModel, { paramsTypeName: 'CardRetrieveParams', isBodySpread: true }),
      ),
    ).toEqual(['method cards.retrieve: a body spread over its variants']);
  });

  it('no longer refuses a nullable, camelCase or excluded field, which task 409 writes; still refuses what no SDK shows', () => {
    const [card] = skeletonModel.models;
    const [id] = card?.properties ?? [];
    if (id === undefined) {
      throw new Error('Card has an id field');
    }
    const nullableId = {
      ...id,
      wireName: 'cardId',
      type: {
        kind: TypeReferenceKind.primitive,
        primitive: PrimitiveKind.string,
        format: null,
        constraints: null,
        isNullable: true,
        isRecursionCut: false,
      },
    } as const;
    const excludedId = { ...id, excludedTargets: ['python'] };
    const dateId = { ...id, type: { ...nullableId.type, isNullable: false, format: 'date' } };

    expect(describeShapes(withModel(skeletonModel, { properties: [nullableId] }))).toEqual([]);
    expect(describeShapes(withModel(skeletonModel, { properties: [excludedId] }))).toEqual([]);
    expect(describeShapes(withModel(skeletonModel, { properties: [dateId] }))).toEqual([
      'model Card: a string of the date format',
    ]);
    expect(
      describeShapes(withModel(skeletonModel, { additionalProperties: nullableId.type })),
    ).toEqual(['model Card: additional properties']);
  });

  it('writes an optional credential (task 414), refuses a client with no environment, and writes a second environment', () => {
    const [apiKey] = skeletonModel.client.options;
    const [production] = skeletonModel.client.environments;
    if (apiKey === undefined || production === undefined) {
      throw new Error('the skeleton fixture has an api_key option and one environment');
    }

    expect(
      describeShapes({
        ...skeletonModel,
        client: {
          ...skeletonModel.client,
          environments: [production, { name: 'sandbox', baseUrl: 'https://sandbox.invalid' }],
        },
      }),
    ).toEqual([]);

    expect(
      describeShapes({
        ...skeletonModel,
        client: {
          ...skeletonModel.client,
          options: [{ ...apiKey, isRequired: false }],
          environments: [],
        },
      }),
    ).toEqual(['the client: no environment']);
  });

  it('writes a non-credential option sent in a header, default headers and a method timeout; refuses what no Python SDK shows (task 435)', () => {
    const [apiKey] = skeletonModel.client.options;
    const [cards] = skeletonModel.resources;
    if (apiKey === undefined || cards === undefined) {
      throw new Error('the skeleton fixture has an api_key option and a cards resource');
    }
    const organization = {
      ...apiKey,
      name: 'organization',
      securitySchemeName: null,
      credentialRole: null,
      isRequired: false,
      transport: { location: OptionTransportLocation.header, name: 'Acme-Organization' },
    };
    const written: ISdkModel = withMethod(
      {
        ...skeletonModel,
        client: {
          ...skeletonModel.client,
          options: [apiKey, organization],
          defaultHeaders: [{ name: 'Acme-Version', value: '2024-01-01' }],
        },
        resources: [{ ...cards, defaultHeaders: [{ name: 'X-Cards', value: '1' }] }],
      },
      { requestDefaults: { timeoutMs: 2000, maxRetries: null } },
    );

    expect(describeShapes(written)).toEqual([]);
    expect(
      describeShapes({
        ...written,
        client: {
          ...written.client,
          options: [
            { ...apiKey, transport: { location: OptionTransportLocation.header, name: 'X-Key' } },
            {
              ...organization,
              transport: { location: OptionTransportLocation.query, name: 'organization' },
            },
          ],
        },
      }),
    ).toEqual([
      'client option api_key: sent beside its scheme',
      'client option organization: sent outside a header',
    ]);
    expect(
      describeShapes(withMethod(written, { requestDefaults: { timeoutMs: null, maxRetries: 0 } })),
    ).toEqual(['method cards.retrieve: a max_retries request default']);
  });

  it('refuses each conformance fixture SDK exactly as recorded: 416 refusals and the findings, no other', async () => {
    const fixtureNames = readdirSync(conformanceFixturesDirectory);
    const refusals = await Promise.all(
      fixtureNames.map(async (name) => {
        const model = withPythonPackage(await buildConformanceFixtureModel(name), 'acme');
        const { shapes } = createTestPythonModule().pythonWriter.inspect(model);
        const owner = phase3Fixtures.includes(name)
          ? 'phase 3, re-check on new evidence'
          : 'F22 (M5)';
        expect(shapes.filter((shape) => shape.owner !== owner)).toEqual([]);
        return [name, shapes.map(({ description }) => description)];
      }),
    );

    expect(Object.fromEntries(refusals)).toEqual(refusalsByFixture);
  });

  it('writes sub-resources (task 475): a nested method is named and a nested resource located by its full path, and a nested webhook, WebSocket or parent-named sub-resource is refused', async () => {
    const model = await buildFixtureModel(subresourcesFixtureDirectory, ['python']);
    const [accounts, ...rest] = model.resources;
    const [cards] = accounts?.subresources ?? [];
    if (accounts === undefined || cards === undefined) {
      throw new Error('the sub-resource fixture has accounts.cards');
    }
    const withCards = (change: Partial<IResourceModel>): ISdkModel => ({
      ...model,
      resources: [{ ...accounts, subresources: [{ ...cards, ...change }] }, ...rest],
    });
    const webhooks = withPythonPackage(await buildConformanceFixtureModel('webhooks'), 'acme');
    const websocket = withPythonPackage(await buildConformanceFixtureModel('websocket'), 'acme');
    const webSocketMethod = websocket.resources.find(
      (resource) => resource.webSocketMethod,
    )?.webSocketMethod;
    const webhookUnwrapMethods =
      webhooks.resources.find((resource) => resource.webhookUnwrapMethods.length > 0)
        ?.webhookUnwrapMethods ?? [];
    const finder = createTestPythonModule().pythonWriter;

    expect(describeShapes(model)).toEqual([]);
    expect(
      describeShapes(
        withCards({ methods: cards.methods.map((method) => ({ ...method, aliasOf: 'x' })) }),
      ),
    ).toEqual(['method accounts.cards.create: an alias']);
    expect(finder.inspect(withCards({ isCustom: true })).shapes).toMatchObject([
      {
        description: 'resource accounts.cards: custom: true',
        configKeyPath: 'resources.accounts.subresources.cards',
      },
    ]);
    expect(describeShapes(withCards({ name: 'accounts' }))).toEqual([
      "resource accounts.accounts: a sub-resource named like its parent, whose module would be the parent's own",
    ]);
    expect(describeShapes(withCards({ webSocketMethod: webSocketMethod ?? null }))).toEqual([
      'resource accounts.cards: a WebSocket method in a sub-resource, which no pinned Python SDK shows',
    ]);
    const [hooks, ...others] = webhooks.resources;
    if (hooks === undefined) {
      throw new Error('the webhooks fixture has a resource');
    }
    expect(
      describeShapes({ ...webhooks, resources: [{ ...hooks, subresources: [cards] }, ...others] }),
    ).toContain('resource webhooks: sub-resources in a webhooks resource');
    expect(describeShapes(withCards({ methods: [], webhookUnwrapMethods }))).toEqual([
      'resource accounts.cards: webhook-unwrap methods in a sub-resource, which no pinned Python SDK shows',
    ]);
  });

  it('raises Python/RequestParamShadowsDefault for a param named timeout, at the param, and refuses its method', () => {
    const [retrieve] = skeletonModel.resources[0]?.methods ?? [];
    const [cardId] = retrieve?.parameters ?? [];
    if (cardId === undefined) {
      throw new Error('cards.retrieve has a card_id parameter');
    }
    const timeout = {
      ...cardId,
      name: 'timeout',
      wireName: 'timeout',
      location: ParameterLocation.query,
      isPositional: false,
      specPointer: '/paths/~1cards~1{card_id}/get/parameters/1',
    };
    const model = withMethod(skeletonModel, {
      parameters: [cardId, timeout],
      paramsTypeName: 'CardRetrieveParams',
    });

    const { shapes, warnings } = createTestPythonModule().pythonWriter.inspect(model);

    expect(shapes.map(({ description }) => description)).toEqual([
      'method cards.retrieve: parameter timeout: the name of the request option timeout',
    ]);
    expect(warnings.filter(({ code }) => code.startsWith('Python/'))).toEqual([
      {
        code: 'Python/RequestParamShadowsDefault',
        severity: 'error',
        specPointer: '/paths/~1cards~1{card_id}/get/parameters/1',
        description:
          'method cards.retrieve: parameter timeout shadows the request option timeout, and the rule Stainless renames it by is UNCONFIRMED',
      },
    ]);
  });

  it('treats idempotency_key as a request option only of a method that takes one', () => {
    const [retrieve] = skeletonModel.resources[0]?.methods ?? [];
    const [cardId] = retrieve?.parameters ?? [];
    if (cardId === undefined) {
      throw new Error('cards.retrieve has a card_id parameter');
    }
    const idempotencyKey = {
      ...cardId,
      name: 'idempotency_key',
      wireName: 'idempotency_key',
      location: ParameterLocation.body,
      isPositional: false,
    };
    const withIdempotencyHeader = (model: ISdkModel): ISdkModel => ({
      ...model,
      client: { ...model.client, idempotencyHeader: 'Idempotency-Key' },
    });
    const change = { parameters: [cardId, idempotencyKey], paramsTypeName: 'CardRetrieveParams' };
    const findCodes = (model: ISdkModel): string[] =>
      createTestPythonModule()
        .pythonWriter.inspect(model)
        .warnings.map(({ code }) => code)
        .filter((code) => code.startsWith('Python/'));

    expect(
      findCodes(
        withIdempotencyHeader(
          withMethod(skeletonModel, { ...change, httpMethod: HttpMethod.post }),
        ),
      ),
    ).toEqual(['Python/RequestParamShadowsDefault']);
    expect(findCodes(withIdempotencyHeader(withMethod(skeletonModel, change)))).toEqual([]);
  });

  it('raises the Python/NameNotAllowed Note for a model named None and refuses the model', () => {
    const { shapes, warnings } = createTestPythonModule().pythonWriter.inspect(
      withModel(skeletonModel, { name: 'None', specPointer: '/components/schemas/None' }),
    );

    expect(shapes.map(({ description }) => description)).toContain(
      'model None: a Python keyword, whose renaming rule is UNCONFIRMED',
    );
    expect(warnings.filter(({ code }) => code.startsWith('Python/'))).toEqual([
      {
        code: 'Python/NameNotAllowed',
        severity: 'note',
        specPointer: '/components/schemas/None',
        description: 'model None: the name is a Python keyword',
      },
    ]);
  });

  it('raises no Unsupported/BehaviourNotWritten Warning: the docstrings are written (task 432)', () => {
    const { warnings } = createTestPythonModule().pythonWriter.inspect(skeletonModel);

    expect(warnings).toEqual([]);
  });

  it('raises no finding beside a refused package', () => {
    const { shapes, warnings } = createTestPythonModule().pythonWriter.inspect({
      ...skeletonModel,
      pythonTarget: { target: 'python' },
    });

    expect(shapes).toHaveLength(1);
    expect(warnings).toEqual([]);
  });
});

describe('PythonUnwritableShapeFinder: resource names (task 476 fix round)', () => {
  it('refuses a webhooks resource with a keyword name once, not twice (fix round 2, concern 4)', async () => {
    const webhooks = withPythonPackage(await buildConformanceFixtureModel('webhooks'), 'acme');
    const [hooks, ...others] = webhooks.resources;
    if (hooks === undefined) {
      throw new Error('the webhooks fixture has a resource');
    }

    expect(
      describeShapes({ ...webhooks, resources: [{ ...hooks, name: 'class' }, ...others] }).filter(
        (shape) => shape.includes('identifier'),
      ),
    ).toEqual([
      'resource class: a webhooks resource name that is no snake_case Python identifier, which no pinned SDK shows renamed',
    ]);
  });

  it('refuses a top-level resource named like a client member or option, at any casing, and no sub-resource (fix round 2, concern 3)', async () => {
    const model = await buildFixtureModel(subresourcesFixtureDirectory, ['python']);
    const [accounts, ...rest] = model.resources;
    const [cards] = accounts?.subresources ?? [];
    if (accounts === undefined || cards === undefined) {
      throw new Error('the sub-resource fixture has accounts.cards');
    }
    const renamed = (name: string): ISdkModel => ({
      ...model,
      resources: [{ ...accounts, name }, ...rest],
    });

    expect(describeShapes(renamed('with-options'))).toEqual([
      'resource with-options: the name of the client member with_options',
    ]);
    expect(describeShapes(renamed('copy'))).toEqual([
      'resource copy: the name of the client member copy',
    ]);
    expect(describeShapes(renamed('api_key'))).toEqual([
      'resource api_key: the name of the client member api_key',
    ]);
    expect(
      describeShapes({
        ...model,
        resources: [{ ...accounts, subresources: [{ ...cards, name: 'copy' }] }, ...rest],
      }),
    ).toEqual([]);
  });

  it('refuses a method named like one of its sub-resources, whose property would replace it (fix round 2, 475 review M-3)', async () => {
    const model = await buildFixtureModel(subresourcesFixtureDirectory, ['python']);
    const [accounts, ...rest] = model.resources;
    const [retrieve] = accounts?.methods ?? [];
    if (accounts === undefined || retrieve === undefined) {
      throw new Error('the sub-resource fixture has accounts.retrieve');
    }

    expect(
      describeShapes({
        ...model,
        resources: [{ ...accounts, methods: [{ ...retrieve, name: 'cards' }] }, ...rest],
      }),
    ).toEqual([
      'resource accounts: a method named like one of its sub-resources, which no pinned Python SDK shows',
    ]);
  });

  it('refuses a webhooks resource name that is no identifier, which no pinned SDK shows renamed, rather than casing it (task 476 fix round, review B-1)', async () => {
    const webhooks = withPythonPackage(await buildConformanceFixtureModel('webhooks'), 'acme');
    const [hooks, ...others] = webhooks.resources;
    if (hooks === undefined) {
      throw new Error('the webhooks fixture has a resource');
    }
    const renamed = { ...webhooks, resources: [{ ...hooks, name: 'web-hooks' }, ...others] };

    expect(describeShapes(renamed)).toContain(
      'resource web-hooks: a webhooks resource name that is no snake_case Python identifier, which no pinned SDK shows renamed',
    );
    expect(describeShapes(webhooks).filter((shape) => shape.includes('identifier'))).toEqual([]);
  });

  it('refuses a resource of the Python name another resource has, at any depth, naming both, and a sub-resource of its cased parent name (task 476 fix round, review B-2)', async () => {
    const model = await buildFixtureModel(subresourcesFixtureDirectory, ['python']);
    const [accounts, ...rest] = model.resources;
    const [cards] = accounts?.subresources ?? [];
    if (accounts === undefined || cards === undefined) {
      throw new Error('the sub-resource fixture has accounts.cards');
    }
    const webhooks = withPythonPackage(await buildConformanceFixtureModel('webhooks'), 'acme');
    const hooks = webhooks.resources.find(
      ({ webhookUnwrapMethods }) => webhookUnwrapMethods.length > 0,
    );
    if (hooks === undefined) {
      throw new Error('the webhooks fixture has a webhooks resource');
    }

    expect(
      describeShapes({
        ...model,
        resources: [
          { ...accounts, name: 'card-accounts' },
          { ...accounts, name: 'card_accounts' },
          ...rest,
        ],
      }),
    ).toEqual(['resource card_accounts: the Python name card_accounts of resource card-accounts']);
    expect(
      describeShapes({
        ...model,
        resources: [
          {
            ...accounts,
            subresources: [
              { ...cards, name: 'cardList' },
              { ...cards, name: 'card_list' },
            ],
          },
          ...rest,
        ],
      }),
    ).toEqual([
      'resource accounts.card_list: the Python name accounts.card_list of resource accounts.cardList',
    ]);
    expect(
      describeShapes({
        ...webhooks,
        resources: [...webhooks.resources, { ...accounts, name: hooks.name }],
      }).filter((shape) => shape.includes('Python name')),
    ).toEqual([`resource ${hooks.name}: the Python name ${hooks.name} of resource ${hooks.name}`]);
    expect(
      describeShapes({
        ...model,
        resources: [
          {
            ...accounts,
            name: 'card-accounts',
            subresources: [{ ...cards, name: 'card_accounts' }],
          },
          ...rest,
        ],
      }),
    ).toEqual([
      "resource card-accounts.card_accounts: a sub-resource named like its parent, whose module would be the parent's own",
    ]);
  });
});

describe('PythonUnwritableShapeFinder: Python identifier clashes (tasks 475 and 476 fix round 3)', () => {
  /** The sub-resource fixture with `accounts.cards` renamed, or `accounts` itself. */
  async function renameResource(depth: 'top' | 'sub', name: string): Promise<string[]> {
    const model = await buildFixtureModel(subresourcesFixtureDirectory, ['python']);
    const [accounts, ...rest] = model.resources;
    const [cards] = accounts?.subresources ?? [];
    if (accounts === undefined || cards === undefined) {
      throw new Error('the sub-resource fixture has accounts.cards');
    }
    const renamed =
      depth === 'top' ? { ...accounts, name } : { ...accounts, subresources: [{ ...cards, name }] };
    return describeShapes({ ...model, resources: [renamed, ...rest] });
  }

  /** The sub-resource fixture with `accounts.retrieve` changed. */
  async function changeRetrieve(change: (method: IMethodModel) => IMethodModel): Promise<string[]> {
    const model = await buildFixtureModel(subresourcesFixtureDirectory, ['python']);
    const [accounts, ...rest] = model.resources;
    if (accounts === undefined) {
      throw new Error('the sub-resource fixture has accounts');
    }
    const methods = accounts.methods.map((method) =>
      method.name === 'retrieve' ? change(method) : method,
    );
    return describeShapes({ ...model, resources: [{ ...accounts, methods }, ...rest] });
  }

  /** A method with every parameter renamed. */
  const renameParameter =
    (name: string) =>
    (method: IMethodModel): IMethodModel => ({
      ...method,
      parameters: method.parameters.map((parameter) => ({ ...parameter, name })),
    });

  it('refuses a sub-resource named like a member of its parent resource class, which the wrapper property or base member would replace (N-1)', async () => {
    expect(await renameResource('sub', 'with_raw_response')).toEqual([
      'resource accounts.with_raw_response: the name of the resource class member with_raw_response',
    ]);
    expect(await renameResource('sub', 'with-streaming-response')).toEqual([
      'resource accounts.with-streaming-response: the name of the resource class member with_streaming_response',
    ]);
    expect(await renameResource('sub', '_client')).toEqual([
      "resource accounts._client: a leading underscore, which the resource class's private members take",
    ]);
    expect(await renameResource('sub', '_accounts')).toEqual([
      "resource accounts._accounts: a leading underscore, which the resource class's private members take",
    ]);
  });

  it("refuses a top-level resource named like one of the client's private members (minor)", async () => {
    expect(await renameResource('top', '_version')).toEqual([
      "resource _version: a leading underscore, which the client's private members take",
    ]);
    expect(await renameResource('top', '_bearer_auth')).toEqual([
      "resource _bearer_auth: a leading underscore, which the client's private members take",
    ]);
  });

  it("refuses a resource whose Python name is self, the wrapper __init__'s first parameter, at any depth and casing (N-2)", async () => {
    const reason = "the name self, which a generated method's first parameter already has";

    expect(await renameResource('top', 'Self')).toEqual([`resource Self: ${reason}`]);
    expect(await renameResource('sub', 'self')).toEqual([`resource accounts.self: ${reason}`]);
  });

  it('refuses a parameter whose Python name is self, at any casing (N-2)', async () => {
    for (const name of ['self', 'Self']) {
      expect(await changeRetrieve(renameParameter(name))).toEqual([
        "method accounts.retrieve: parameter account_id: the name self, which a generated method's first parameter already has",
      ]);
    }
  });

  it('refuses a parameter named like an imported helper its method body calls (476-S)', async () => {
    for (const name of ['maybe_transform', 'make_request_options', 'cast']) {
      expect(await changeRetrieve(renameParameter(name))).toEqual([
        `method accounts.retrieve: parameter account_id: the name ${name}, which the generated code already binds for an imported helper or local`,
      ]);
    }
  });

  it("refuses a resource named like an imported helper its wrapper class's body calls (476-S)", async () => {
    const reason =
      'the name to_raw_response_wrapper, which the generated code already binds for an imported helper or local';

    expect(await renameResource('top', 'to_raw_response_wrapper')).toEqual([
      `resource to_raw_response_wrapper: ${reason}`,
    ]);
    expect(await renameResource('sub', 'to_raw_response_wrapper')).toEqual([
      `resource accounts.to_raw_response_wrapper: ${reason}`,
    ]);
  });

  it("refuses a method named like a helper its class body's defaults and decorators evaluate (476-S)", async () => {
    for (const name of ['not_given', 'omit', 'cached_property', 'required_args', 'overload']) {
      expect(await changeRetrieve((method) => ({ ...method, name }))).toEqual([
        `method accounts.${name}: the name ${name}, which the generated code already binds for an imported helper or local`,
      ]);
    }
  });

  it("refuses a parameter named like the multipart body's extracted_files local (476-S)", async () => {
    expect(await changeRetrieve(renameParameter('extracted_files'))).toEqual([
      'method accounts.retrieve: parameter account_id: the name extracted_files, which the generated code already binds for an imported helper or local',
    ]);
  });

  it('refuses a parameter named like its own params module (476-S)', async () => {
    const skeletonModel = await buildFixtureModel(skeletonFixtureDirectory, ['python']);
    const [retrieve] = skeletonModel.resources[0]?.methods ?? [];
    const [cardId] = retrieve?.parameters ?? [];
    if (cardId === undefined) {
      throw new Error('cards.retrieve has a card_id parameter');
    }
    const paramsModule = {
      ...cardId,
      name: 'card_retrieve_params',
      wireName: 'card_retrieve_params',
      location: ParameterLocation.query,
      isPositional: false,
    };
    const model = withMethod(skeletonModel, {
      parameters: [cardId, paramsModule],
      paramsTypeName: 'CardRetrieveParams',
    });

    expect(describeShapes(model)).toEqual([
      'method cards.retrieve: parameter card_retrieve_params: the name card_retrieve_params, which the generated method body already uses for its params module',
    ]);
  });

  it('refuses a method named like a member of its resource class (N-1)', async () => {
    expect(
      await changeRetrieve((method) => ({ ...method, name: 'with_streaming_response' })),
    ).toEqual([
      'method accounts.with_streaming_response: the name of the resource class member with_streaming_response',
    ]);
    expect(await changeRetrieve((method) => ({ ...method, name: '_get' }))).toEqual([
      "method accounts._get: a leading underscore, which the resource class's private members take",
    ]);
  });
});
