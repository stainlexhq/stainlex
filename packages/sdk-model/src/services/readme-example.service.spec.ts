import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { describe, expect, it } from 'vitest';

import { buildInlineSdkModel } from './sdk-model-build.spec-support.js';

/** A spec with `get /accounts/{account_id}`, `post /accounts` (name required) and `get /health`. */
const accountsSpec = [
  'openapi: 3.0.3',
  'info: { title: Acme, version: 1.0.0 }',
  'paths:',
  '  /accounts/{account_id}:',
  '    get:',
  '      parameters: [{ name: account_id, in: path, required: true, schema: { type: string } }]',
  "      responses: { '200': { description: OK } }",
  '  /accounts:',
  '    post:',
  '      requestBody:',
  '        content:',
  '          application/json:',
  '            schema:',
  '              type: object',
  '              required: [name]',
  '              properties: { name: { type: string }, nickname: { type: string } }',
  "      responses: { '200': { description: OK } }",
  '  /health:',
  '    get:',
  "      responses: { '200': { description: OK } }",
  '',
].join('\n');

/**
 * Writes a config whose README example is the given flow map.
 *
 * @param example - the `readme.example_requests.default` value, or `null` for no `readme`.
 * @param methods - extra method lines under `accounts`.
 */
function accountsConfig(example: string | null, methods: readonly string[] = []): string {
  return [
    'organization: { name: acme, docs: https://docs.acme.example }',
    'environments: { production: https://api.acme.example }',
    'resources:',
    '  $client:',
    '    methods:',
    '      health: get /health',
    '  accounts:',
    '    methods:',
    '      retrieve: get /accounts/{account_id}',
    '      create: post /accounts',
    ...methods,
    ...(example === null ? [] : ['readme:', '  example_requests:', `    default: ${example}`]),
    'targets:',
    '  typescript: { package_name: acme }',
    '',
  ].join('\n');
}

/** The slot keys an example that sets none of them carries: all `null`. */
const noSlotKeys = {
  responseProperty: null,
  assignTo: null,
  fileParam: null,
  filePath: null,
  exampleProperties: null,
};

describe('README examples in the SDK model (F34, G47-I3)', () => {
  it('resolves an example to its method, with its params, the package name and the docs link', async () => {
    const { model } = await buildInlineSdkModel(
      accountsSpec,
      accountsConfig('{ type: request, endpoint: post /accounts, params: { name: Jane } }'),
    );

    expect(model.readmeExamples).toEqual([
      {
        name: 'default',
        resourcePath: ['accounts'],
        methodName: 'create',
        params: { name: 'Jane' },
        ...noSlotKeys,
      },
    ]);
    expect(model.targetPackages).toEqual([
      {
        target: 'typescript',
        packageName: 'acme',
        directory: '.',
        releaseAssetPattern: null,
        registries: [],
      },
    ]);
    expect(model.docsUrl).toBe('https://docs.acme.example');
  });

  it('has no example and no Error when the config sets none', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(accountsSpec, accountsConfig(null));

    expect(model.readmeExamples).toEqual([]);
    expect(diagnostics.filter(({ code }) => code.startsWith('ReadmeExample/'))).toEqual([]);
  });

  it('resolves an example of a $client method to an empty resource path', async () => {
    const { model } = await buildInlineSdkModel(
      accountsSpec,
      accountsConfig('{ endpoint: GET /health }'),
    );

    expect(model.readmeExamples).toEqual([
      { name: 'default', resourcePath: [], methodName: 'health', params: {}, ...noSlotKeys },
    ]);
  });

  it('an endpoint that is no configured method is ReadmeExample/EndpointNotConfigured, at its endpoint', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      accountsSpec,
      accountsConfig('{ endpoint: delete /accounts }'),
    );

    expect(model.readmeExamples).toEqual([]);
    expect(
      diagnostics.find(({ code }) => code === 'ReadmeExample/EndpointNotConfigured'),
    ).toMatchObject({
      severity: DiagnosticSeverity.error,
      location: { spec: null, config: { keyPath: 'readme.example_requests.default.endpoint' } },
    });
  });

  it('a missing required param is ReadmeExample/MissingParam, and the example is left out', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      accountsSpec,
      accountsConfig('{ endpoint: post /accounts, params: { nickname: J } }'),
    );

    const missingParam = diagnostics.find(({ code }) => code === 'ReadmeExample/MissingParam');

    expect(model.readmeExamples).toEqual([]);
    expect(missingParam?.severity).toBe(DiagnosticSeverity.note);
    expect(missingParam?.message).toContain('gives no name');
  });

  it('a missing positional param is ReadmeExample/MissingParam too', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      accountsSpec,
      accountsConfig("{ endpoint: 'get /accounts/{account_id}' }"),
    );

    expect(model.readmeExamples).toEqual([]);
    expect(diagnostics.map(({ code }) => code)).toContain('ReadmeExample/MissingParam');
  });

  it('an unknown param is ReadmeExample/UnknownProperty and left out of the example', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      accountsSpec,
      accountsConfig('{ endpoint: post /accounts, params: { name: Jane, age: 3 } }'),
    );

    expect(model.readmeExamples[0]?.params).toEqual({ name: 'Jane' });
    expect(diagnostics.find(({ code }) => code === 'ReadmeExample/UnknownProperty')).toMatchObject({
      severity: DiagnosticSeverity.note,
      location: { spec: null, config: { keyPath: 'readme.example_requests.default.params.age' } },
    });
  });

  it('an unknown key inside an object is ReadmeExample/UnknownProperty and left out, at any depth', async () => {
    const spec = accountsSpec.replace(
      'name: { type: string }',
      'name: { type: string }, address: { type: object, properties: { city: { type: string }, lines: { type: array, items: { type: object, properties: { text: { type: string } } } } } }, labels: { type: object, additionalProperties: { type: string } }',
    );
    const { model, diagnostics } = await buildInlineSdkModel(
      spec,
      accountsConfig(
        '{ endpoint: post /accounts, params: { name: Jane, labels: { any: key }, address: { city: Ghent, ctiy: X, lines: [{ text: a, txet: b }] } } }',
      ),
    );

    expect(spec).not.toBe(accountsSpec);
    expect(model.readmeExamples[0]?.params).toEqual({
      name: 'Jane',
      labels: { any: 'key' },
      address: { city: 'Ghent', lines: [{ text: 'a' }] },
    });
    expect(
      diagnostics
        .filter(({ code }) => code === 'ReadmeExample/UnknownProperty')
        .map(({ message }) => message),
    ).toEqual([
      expect.stringContaining('passes address.lines.txet, which is not a field'),
      expect.stringContaining('passes address.ctiy, which is not a field'),
    ]);
  });

  it('calls the method an alias points to, not the alias, when both are bound to the endpoint', async () => {
    const { model } = await buildInlineSdkModel(
      accountsSpec,
      accountsConfig('{ endpoint: post /accounts, params: { name: Jane } }', [
        '      make: { type: alias, to: create }',
      ]),
    );

    expect(model.readmeExamples[0]?.methodName).toBe('create');
  });

  it('a missing param with no params key is located at the example itself (m7)', async () => {
    const { diagnostics } = await buildInlineSdkModel(
      accountsSpec,
      accountsConfig('{ endpoint: post /accounts }'),
    );

    expect(diagnostics.find(({ code }) => code === 'ReadmeExample/MissingParam')).toMatchObject({
      location: { spec: null, config: { keyPath: 'readme.example_requests.default' } },
    });
  });

  it("matches a resource's own method before its sub-resources' (m6)", async () => {
    const { model } = await buildInlineSdkModel(
      accountsSpec,
      accountsConfig('{ endpoint: post /accounts, params: { name: Jane } }', [
        '    subresources:',
        '      drafts:',
        '        methods:',
        '          create: post /accounts',
      ]),
    );

    expect(model.readmeExamples[0]?.resourcePath).toEqual(['accounts']);
  });

  it('an example calling a method a generated target leaves out is ReadmeExample/EndpointNotConfigured for that target (m3)', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      accountsSpec,
      accountsConfig('{ endpoint: post /accounts, params: { name: Jane } }').replace(
        '      create: post /accounts',
        '      create: { endpoint: post /accounts, skip: [typescript] }',
      ),
    );

    expect(model.readmeExamples).toEqual([]);
    expect(
      diagnostics.find(({ code }) => code === 'ReadmeExample/EndpointNotConfigured'),
    ).toMatchObject({
      severity: DiagnosticSeverity.error,
      target: 'typescript',
      location: { spec: null, config: { keyPath: 'readme.example_requests.default.endpoint' } },
    });
  });
});

/** A spec whose `post /tokens` has a required `x-stainless-const` query parameter the SDK fills in. */
const tokensSpec = [
  'openapi: 3.0.3',
  'info: { title: Acme, version: 1.0.0 }',
  'paths:',
  '  /tokens:',
  '    post:',
  '      parameters:',
  '        - { name: api_version, in: query, required: true, schema: { type: string, enum: [v1], x-stainless-const: true } }',
  '      requestBody:',
  '        content:',
  '          application/json:',
  '            schema: { type: object, required: [name], properties: { name: { type: string } } }',
  "      responses: { '200': { description: OK } }",
  '',
].join('\n');

/** The config of `tokensSpec`, with the given README example. */
function tokensConfig(example: string): string {
  return [
    'organization: { name: acme }',
    'environments: { production: https://api.acme.example }',
    'resources:',
    '  tokens:',
    '    methods:',
    '      create: post /tokens',
    'readme:',
    '  example_requests:',
    `    default: ${example}`,
    'targets:',
    '  typescript: { package_name: acme }',
    '',
  ].join('\n');
}

describe('README examples and constants the SDK fills in (F34, F19)', () => {
  it('keeps an example that leaves out a required filled constant, with no MissingParam', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      tokensSpec,
      tokensConfig('{ endpoint: post /tokens, params: { name: Jane } }'),
    );

    expect(model.readmeExamples).toEqual([
      {
        name: 'default',
        resourcePath: ['tokens'],
        methodName: 'create',
        params: { name: 'Jane' },
        ...noSlotKeys,
      },
    ]);
    expect(diagnostics.filter(({ code }) => code.startsWith('ReadmeExample/'))).toEqual([]);
  });

  it('leaves a filled constant the example sets out of the call and reports it', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      tokensSpec,
      tokensConfig('{ endpoint: post /tokens, params: { name: Jane, api_version: v1 } }'),
    );

    expect(model.readmeExamples[0]?.params).toEqual({ name: 'Jane' });
    expect(
      diagnostics
        .filter(({ code }) => code.startsWith('ReadmeExample/'))
        .map(({ code, severity, fix }) => [code, severity, fix]),
    ).toEqual([
      [
        'ReadmeExample/UnknownProperty',
        DiagnosticSeverity.note,
        'Remove api_version; the SDK sends it.',
      ],
    ]);
  });
});

describe('README examples and soft-required params (F34, F6)', () => {
  it('reports a soft-required query param the example leaves out as MissingParam, and writes no example', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      tokensSpec.replace(
        '        - { name: api_version,',
        '        - { name: region, in: query, x-stainless-soft-required: true, schema: { type: string } }\n        - { name: api_version,',
      ),
      tokensConfig('{ endpoint: post /tokens, params: { name: Jane } }'),
    );

    expect(model.readmeExamples).toEqual([]);
    expect(
      diagnostics
        .filter(({ code }) => code.startsWith('ReadmeExample/'))
        .map(({ code, message }) => [code, message]),
    ).toEqual([
      [
        'ReadmeExample/MissingParam',
        'The README example gives no region, which create requires, so the README has no example call.',
      ],
    ]);
  });
});

/**
 * Writes the accounts config with the given README example slots, each a `name: flow map` line.
 *
 * @param slots - the lines under `readme.example_requests`.
 */
function slotsConfig(slots: readonly string[]): string {
  return accountsConfig(null).replace(
    'targets:',
    ['readme:', '  example_requests:', ...slots.map((slot) => `    ${slot}`), 'targets:'].join(
      '\n',
    ),
  );
}

describe('every README example slot (F34, M2-Q31)', () => {
  it("the errors slot inherits default's endpoint and params, and keeps its example_properties", async () => {
    const { model } = await buildInlineSdkModel(
      accountsSpec,
      slotsConfig([
        'default: { endpoint: post /accounts, params: { name: Jane } }',
        'errors: { example_properties: { code: 1 } }',
      ]),
    );

    expect(model.readmeExamples.map(({ name }) => name)).toEqual(['default', 'errors']);
    expect(model.readmeExamples[1]).toMatchObject({
      resourcePath: ['accounts'],
      methodName: 'create',
      params: { name: 'Jane' },
      exampleProperties: { code: 1 },
    });
  });

  it("a slot's own endpoint and params replace default's, and the slot order is the schema's", async () => {
    const { model } = await buildInlineSdkModel(
      accountsSpec,
      slotsConfig([
        'timeouts: { endpoint: get /health }',
        'default: { endpoint: post /accounts, params: { name: Jane } }',
      ]),
    );

    expect(model.readmeExamples.map(({ name, methodName }) => [name, methodName])).toEqual([
      ['default', 'create'],
      ['timeouts', 'health'],
    ]);
    expect(model.readmeExamples[1]?.params).toEqual({});
  });

  it('assign_to names the result variable and response_property the property shown', async () => {
    const responseSpec = accountsSpec.replace(
      "      responses: { '200': { description: OK } }\n  /health:",
      [
        '      responses:',
        "        '200':",
        '          description: OK',
        '          content:',
        '            application/json:',
        '              schema: { type: object, properties: { id: { type: string } } }',
        '  /health:',
      ].join('\n'),
    );
    const { model } = await buildInlineSdkModel(
      responseSpec,
      slotsConfig([
        'default: { endpoint: post /accounts, params: { name: Jane } }',
        'headline: { assign_to: account, response_property: id }',
      ]),
    );

    expect(model.readmeExamples.find(({ name }) => name === 'headline')).toMatchObject({
      assignTo: 'account',
      responseProperty: 'id',
    });
  });

  it('file_uploads carries its file_path, and drops a file_param that is not a file parameter (task 133a)', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      accountsSpec,
      slotsConfig([
        'default: { endpoint: post /accounts, params: { name: Jane } }',
        'file_uploads: { file_param: name, file_path: docs/report.pdf }',
      ]),
    );

    expect(model.readmeExamples.find(({ name }) => name === 'file_uploads')).toMatchObject({
      fileParam: null,
      filePath: 'docs/report.pdf',
    });
    expect(diagnostics.map(({ code }) => code)).toContain('ReadmeExample/InvalidParameter');
  });

  it('a slot with no endpoint of its own and no default is ReadmeExample/EndpointNotConfigured, at the slot', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      accountsSpec,
      slotsConfig(['retries: { assign_to: account }']),
    );

    expect(model.readmeExamples).toEqual([]);
    expect(
      diagnostics.find(({ code }) => code === 'ReadmeExample/EndpointNotConfigured'),
    ).toMatchObject({
      severity: DiagnosticSeverity.error,
      location: { spec: null, config: { keyPath: 'readme.example_requests.retries' } },
    });
  });

  it('reports a slot finding at that slot, not at default', async () => {
    const { diagnostics } = await buildInlineSdkModel(
      accountsSpec,
      slotsConfig([
        'default: { endpoint: post /accounts, params: { name: Jane } }',
        'errors: { params: { name: Jane, age: 3 } }',
      ]),
    );

    expect(diagnostics.find(({ code }) => code === 'ReadmeExample/UnknownProperty')).toMatchObject({
      location: { spec: null, config: { keyPath: 'readme.example_requests.errors.params.age' } },
    });
  });
});

describe('README examples and headers the client sends (OD-59)', () => {
  it('leaves a client-managed header the example sets out of the call, as a parameter the method lacks', async () => {
    const spec = tokensSpec.replace(
      '        - { name: api_version, in: query',
      '        - { name: acme-version, in: header, schema: { type: string } }\n        - { name: api_version, in: query',
    );
    const config = tokensConfig(
      "{ endpoint: post /tokens, params: { name: Jane, acme-version: '2' } }",
    ).replace(
      'resources:',
      "client_settings: { default_headers: { Acme-Version: '1' } }\nresources:",
    );

    const { model, diagnostics } = await buildInlineSdkModel(spec, config);

    expect(model.readmeExamples[0]?.params).toEqual({ name: 'Jane' });
    expect(
      diagnostics
        .filter(({ code }) => code === 'ReadmeExample/UnknownProperty')
        .map(({ message }) => message),
    ).toEqual([
      'The README example passes acme-version, which is not a parameter of create, so it is left out of the call.',
    ]);
  });
});
