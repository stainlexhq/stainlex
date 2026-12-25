import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { type ITargetWarning, type IUnwritableShape, TestValueKind } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { createTypescriptModule } from '../typescript.module.js';
import {
  buildRequestContext,
  findMethod,
  testValueDeriverService,
  testValueService,
} from './test-value.spec-support.js';

/** A test value as written, and the kind of its structured value. */
interface IDerivedValue {
  /** The value as TypeScript, or `null`. */
  text: string | null;
  /** The structured value's kind, or `null` when there is none. */
  kind: TestValueKind | null;
}

/** A test value as written, and the descriptions of the shapes its render refused. */
interface IRenderedValue {
  /** The value as TypeScript, or `null`. */
  text: string | null;
  /** Each refused shape's description, in the order recorded. */
  refusals: readonly string[];
}

/** A body whose `thing` is a declared model with read-only fields, one of them required. */
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);

/**
 * Builds the SDK model of a spec and a config written inline, through the real pipeline.
 *
 * @param specYaml - the whole spec.
 * @param configYaml - the whole config.
 * @returns the SDK model.
 */
export async function buildInlineModel(specYaml: string, configYaml: string): Promise<ISdkModel> {
  const directory = mkdtempSync(join(tmpdir(), 'stainlex-test-values-'));
  const specPath = join(directory, 'openapi.yml');
  const configPath = join(directory, 'stainless.yml');
  writeFileSync(specPath, specYaml);
  writeFileSync(configPath, configYaml);
  try {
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
      throw new Error('the inline spec or config did not load');
    }
    return sdkModelBuilderService.build(
      {
        spec,
        configDocument,
        config,
        editions: configModule.editionService.resolve(config, collector, configDocument.positions),
        extensionScanTargets: { enabledTargets: ['typescript'], generatedTargets: ['typescript'] },
        reservedTypeNames: [],
      },
      collector,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

const specYaml = [
  'openapi: 3.0.3',
  'info: { title: Things API, version: 1.0.0 }',
  'paths:',
  '  /things:',
  '    post:',
  '      requestBody:',
  '        required: true',
  '        content:',
  '          application/json:',
  '            schema:',
  '              type: object',
  '              required: [thing]',
  "              properties: { thing: { $ref: '#/components/schemas/Thing' } }",
  "      responses: { '204': { description: Done. } }",
  'components:',
  '  schemas:',
  '    Thing:',
  '      type: object',
  '      additionalProperties: false',
  '      required: [version, name]',
  '      properties:',
  '        id: { type: string, readOnly: true }',
  "        version: { allOf: [{ $ref: '#/components/schemas/Version' }, { readOnly: true }] }",
  '        name: { type: string }',
  '    Version: { type: string }',
].join('\n');

const configYaml = [
  'organization: { name: acme }',
  'environments: { production: https://api.acme.example }',
  'targets:',
  '  typescript: { package_name: acme }',
  'resources:',
  '  things:',
  '    models: { thing: Thing }',
  '    methods:',
  '      create: post /things',
  '',
].join('\n');

describe('readOnly properties in request values (T3)', () => {
  it('leaves an optional readOnly property of a declared model out, and keeps one its type requires', async () => {
    const model = await buildInlineModel(specYaml, configYaml);
    const thing = findMethod(model, 'create').parameters.find(({ name }) => name === 'thing');
    if (thing === undefined) {
      throw new Error('the thing parameter was not built');
    }

    expect(
      testValueService.renderValue(thing.type, 'thing', buildRequestContext(model, true)),
    ).toBe("{ name: 'name', version: 'version' }");
  });
});

/** A config of one resource whose `create` posts to `/things`, with no declared model. */
const plainConfigYaml = configYaml.replace('    models: { thing: Thing }\n', '');

/** A spec whose `POST /things` body has one property, `value`, of the schema given. */
function buildValueSpec(valueSchema: readonly string[], components: readonly string[]): string {
  return [
    'openapi: 3.0.3',
    'info: { title: Things API, version: 1.0.0 }',
    'paths:',
    '  /things:',
    '    post:',
    '      requestBody:',
    '        required: true',
    '        content:',
    '          application/json:',
    '            schema:',
    '              type: object',
    '              required: [value]',
    '              properties:',
    '                value:',
    ...valueSchema.map((line) => `                  ${line}`),
    "      responses: { '204': { description: Done. } }",
    'components:',
    '  schemas:',
    '    Unused: { type: string }',
    ...components,
  ].join('\n');
}

/** Writes the value of `things.create`'s `value` parameter, collecting the shapes refused. */
async function renderBodyValue(
  valueSchema: readonly string[],
  includesOptional: boolean,
  components: readonly string[] = [],
): Promise<IRenderedValue> {
  const model = await buildInlineModel(buildValueSpec(valueSchema, components), plainConfigYaml);
  const value = findMethod(model, 'create').parameters.find(({ name }) => name === 'value');
  if (value === undefined) {
    throw new Error('the value parameter was not built');
  }
  const shapes: IUnwritableShape[] = [];
  const context = {
    ...buildRequestContext(model, includesOptional),
    findings: { shapes, subject: 'method things.create', specPointer: null },
  };
  return {
    text: testValueService.renderValue(value.type, 'value', context),
    refusals: shapes.map(({ description }) => description),
  };
}

describe('object keywords in test values (T2, T4, T5, T6, T7)', () => {
  it('gives an object whose required name no property declares no value, and refuses nothing (T2, D2-c)', async () => {
    const { text, refusals } = await renderBodyValue(
      ['type: object', 'required: [name, ips]', 'properties: { name: { type: string } }'],
      false,
    );

    expect(text).toBeNull();
    expect(refusals).toEqual([]);
  });

  it('writes a lone allOf with a length beside it at that length (T2)', async () => {
    const { text } = await renderBodyValue(
      ["allOf: [{ $ref: '#/components/schemas/Identifier' }]", 'minLength: 32'],
      false,
      ['    Identifier: { type: string, maxLength: 32 }'],
    );

    expect(text).toBe(`'${'value'.padEnd(32, 'x')}'`);
  });

  it('takes the next variant of a union whose first variant requires a name it does not declare (T2)', async () => {
    const { text, refusals } = await renderBodyValue(
      [
        'type: object',
        'properties: { kind: { type: string, enum: [ip, identity] } }',
        'discriminator: { propertyName: kind }',
        'oneOf:',
        "  - $ref: '#/components/schemas/Ip'",
        "  - $ref: '#/components/schemas/Identity'",
      ],
      false,
      [
        '    Ip: { type: object, required: [name, ips], properties: { kind: { type: string, enum: [ip] }, name: { type: string } } }',
        '    Identity: { type: object, required: [kind, name], properties: { kind: { type: string, enum: [identity] }, name: { type: string } } }',
      ],
    );

    expect(text).toBe("{ kind: 'identity', name: 'name' }");
    expect(refusals).toEqual([]);
  });

  it('takes the next variant of a union whose sibling required names a property the first lacks (I3)', async () => {
    const { text, refusals } = await renderBodyValue(
      [
        'oneOf:',
        "  - $ref: '#/components/schemas/ByHost'",
        "  - $ref: '#/components/schemas/ByTarget'",
        'required: [target]',
      ],
      false,
      [
        // ByHost is closed, so the value matches ByTarget alone: an open ByHost would make it U1 (D4).
        '    ByHost: { type: object, title: ByHost, additionalProperties: false, properties: { host: { type: string } } }',
        '    ByTarget: { type: object, title: ByTarget, properties: { target: { type: string }, url: { type: string } } }',
      ],
    );

    expect(text).toBe("{ target: 'target' }");
    expect(refusals).toEqual([]);
  });

  it('fills optional fields up to minProperties and leaves them out down to maxProperties (T4)', async () => {
    const atLeastOne = await renderBodyValue(
      [
        'type: object',
        'minProperties: 1',
        'properties: { branch: { type: string }, tag: { type: string } }',
      ],
      false,
    );
    const atMostOne = await renderBodyValue(
      [
        'type: object',
        'maxProperties: 1',
        'properties: { branch: { type: string }, tag: { type: string } }',
      ],
      true,
    );

    expect([atLeastOne.text, atMostOne.text]).toEqual([
      "{ branch: 'branch' }",
      "{ branch: 'branch' }",
    ]);
    expect([...atLeastOne.refusals, ...atMostOne.refusals]).toEqual([]);
  });

  it('gives an object with minProperties above its properties no value, and refuses nothing (T4, D2-c)', async () => {
    const { text, refusals } = await renderBodyValue(
      ['type: object', 'minProperties: 2', 'properties: { branch: { type: string } }'],
      false,
    );

    expect(text).toBeNull();
    expect(refusals).toEqual([]);
  });

  it('fills the first of each set of alternative required names, and for a oneOf leaves the others out (T5)', async () => {
    const mail = [
      'type: object',
      'required: [from]',
      'properties: { from: { type: string }, to: { type: string }, cc: { type: string }, text: { type: string }, html: { type: string } }',
      'allOf:',
      '  - anyOf: [{ type: object, required: [to] }, { type: object, required: [cc] }]',
      '  - oneOf: [{ type: object, required: [text] }, { type: object, required: [html] }]',
    ];
    const requiredOnly = await renderBodyValue(mail, false);
    const allParams = await renderBodyValue(mail, true);

    expect(requiredOnly.text).toBe("{ from: 'from', text: 'text', to: 'to' }");
    expect(allParams.text).toBe("{ from: 'from', cc: 'cc', text: 'text', to: 'to' }");
  });

  it('skips a oneOf alternative that would complete another, for the next (m9)', async () => {
    const { text, refusals } = await renderBodyValue(
      [
        'type: object',
        'properties: { a: { type: string }, b: { type: string } }',
        'oneOf: [{ type: object, required: [a, b] }, { type: object, required: [a] }]',
      ],
      true,
    );

    expect(text).toBe("{ a: 'a' }");
    expect(refusals).toEqual([]);
  });

  it('leaves out the last optional property that completes a not: {required} set (T6)', async () => {
    const { text } = await renderBodyValue(
      [
        'type: object',
        'properties: { name: { type: string }, origin: { type: string }, integration: { type: string } }',
        'not: { type: object, required: [origin, integration] }',
      ],
      true,
    );

    expect(text).toBe("{ integration: 'integration', name: 'name' }");
  });

  it('writes an own property over a variant entry of the same key, constrained by both, and applies the variant’s not (T6, T7)', async () => {
    const page = [
      'type: object',
      'properties: { timeout: { type: number }, html: { type: string, minLength: 1 }, url: { type: string, format: uri } }',
      'oneOf:',
      '  - { type: object, required: [url], properties: { html: { type: string }, url: { type: string } }, not: { required: [html] } }',
      '  - { type: object, required: [html], properties: { html: { type: string }, url: { type: string } }, not: { required: [url] } }',
    ];
    const requiredOnly = await renderBodyValue(page, false);
    const allParams = await renderBodyValue(page, true);

    expect(requiredOnly.text).toBe("{ url: 'https://example.com' }");
    expect(allParams.text).toBe("{ url: 'https://example.com', timeout: 0 }");
  });
});

describe('an object whose oneOf or anyOf lists untyped required-only entries (D2-e)', () => {
  const build = [
    'type: object',
    'properties: { branch: { type: string }, commit_hash: { type: string }, seed: { type: string } }',
    'anyOf: [{ required: [commit_hash] }, { required: [branch] }]',
  ];

  it('keeps its properties and fills the first alternative, with nothing refused', async () => {
    const requiredOnly = await renderBodyValue(build, false);
    const allParams = await renderBodyValue(build, true);

    expect([requiredOnly.text, allParams.text]).toEqual([
      "{ commit_hash: 'commit_hash' }",
      "{ branch: 'branch', commit_hash: 'commit_hash', seed: 'seed' }",
    ]);
    expect([...requiredOnly.refusals, ...allParams.refusals]).toEqual([]);
  });

  it('is written as its properties, and the writer refuses no shape', async () => {
    const model = await buildInlineModel(buildValueSpec(build, []), plainConfigYaml);
    const { typeScriptWriter } = createTypescriptModule(modelNamingService);
    const files = await typeScriptWriter.write(model, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    const things = files.find(({ path }) => path === 'src/resources/things.ts')?.content ?? '';

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    expect(things).toContain('commit_hash?: string;');
    expect(things).not.toContain('unknown');
  });
});

describe('a oneOf value that matches one variant alone, through the pipeline (T8b)', () => {
  it('pads app_id past the shorter variant, and keeps an anyOf as it was', async () => {
    const oneOf = await renderBodyValue(
      ['oneOf: [{ type: string, maxLength: 32 }, { type: string, maxLength: 36 }]'],
      false,
    );
    const anyOf = await renderBodyValue(
      ['anyOf: [{ type: string, maxLength: 32 }, { type: string, maxLength: 36 }]'],
      false,
    );

    expect([oneOf.text, anyOf.text]).toEqual([`'${'value'.padEnd(33, 'x')}'`, "'value'"]);
  });

  it('takes the variant whose required fields another variant lacks, its readOnly ids left out (spectrum, m8)', async () => {
    const ids =
      '{ type: object, required: [id], properties: { id: { type: string, readOnly: true } } }';
    const { text, refusals } = await renderBodyValue(
      [
        'oneOf:',
        `  - allOf: [${ids}, { type: object, required: [protocol, traffic_type], properties: { protocol: { type: string }, traffic_type: { type: string, enum: [direct, http] } } }]`,
        `  - allOf: [${ids}, { type: object, required: [protocol], properties: { protocol: { type: string } } }]`,
      ],
      false,
    );

    expect(text).toBe("{ protocol: 'protocol' }");
    expect(refusals).toEqual([]);
  });

  it('takes the first of many credential variants whose required fields no other variant’s value matches (posture config, m8)', async () => {
    const credentials = (required: string, properties: string): string =>
      `  - { type: object, required: [${required}], properties: { ${properties} } }`;
    const { text } = await renderBodyValue(
      [
        'type: object',
        'oneOf:',
        credentials(
          'api_url, auth_url, client_id, client_secret',
          'api_url: { type: string }, auth_url: { type: string }, client_id: { type: string }, client_secret: { type: string }',
        ),
        credentials(
          'customer_id, client_id, client_secret',
          'customer_id: { type: string }, client_id: { type: string }, client_secret: { type: string }',
        ),
        credentials(
          'client_id, client_secret',
          'client_id: { type: string }, client_secret: { type: string }',
        ),
        credentials(
          'api_url, client_secret',
          'api_url: { type: string }, client_secret: { type: string }',
        ),
      ],
      false,
    );

    expect(text).toBe("{ client_id: 'client_id', client_secret: 'client_secret' }");
  });

  it('gives an object with a oneOf of object variants the enum only its variant allows (configuration)', async () => {
    const { text, refusals } = await renderBodyValue(
      [
        'type: object',
        'oneOf:',
        '  - { type: object, properties: { target: { type: string, enum: [ip] }, value: { type: string } } }',
        '  - { type: object, properties: { target: { type: string, enum: [ip6] }, value: { type: string } } }',
      ],
      false,
    );

    expect(text).toBe("{ target: 'ip' }");
    expect(refusals).toEqual([]);
  });
});

describe('an object beside a oneOf of declared models no candidate makes exclusive (D3 I1)', () => {
  const pets = [
    '    Cat: { type: object, required: [kind], properties: { kind: { type: string }, lives: { type: integer } } }',
    '    Dog: { type: object, required: [kind], properties: { kind: { type: string }, bark: { type: string } } }',
  ];
  const petConfig = plainConfigYaml.replace(
    '    methods:',
    '    models: { cat: Cat, dog: Dog }\n    methods:',
  );

  /** The object `{id} & <union>[Cat, Dog]`. */
  const petSchema = (unionKey: string): string[] => [
    'type: object',
    'required: [id]',
    'properties: { id: { type: string } }',
    `${unionKey}: [{ $ref: '#/components/schemas/Cat' }, { $ref: '#/components/schemas/Dog' }]`,
  ];

  /** Derives `value` of the schema given as a structured value and as text. */
  async function derivePet(
    valueSchema: readonly string[],
    components: readonly string[] = pets,
    config = petConfig,
  ): Promise<IDerivedValue> {
    const model = await buildInlineModel(buildValueSpec(valueSchema, components), config);
    const value = findMethod(model, 'create').parameters.find(({ name }) => name === 'value');
    if (value === undefined) {
      throw new Error('the value parameter was not built');
    }
    const context = buildRequestContext(model, false);
    return {
      text: testValueService.renderValue(value.type, 'value', context),
      kind: testValueDeriverService.deriveValue(value.type, 'value', context)?.kind ?? null,
    };
  }

  it('keeps the variant’s required fields as an anyOf does, and marks the object ambiguous, which writes nothing (D4)', async () => {
    const anyOf = await derivePet(petSchema('anyOf'));
    const oneOf = await derivePet(petSchema('oneOf'));

    expect(anyOf).toEqual({ text: "{ kind: 'kind', id: 'id' }", kind: TestValueKind.object });
    expect(oneOf).toEqual({ text: null, kind: TestValueKind.ambiguous });
  });

  it('keeps the mark of such an object a declared model composes (D3 m4)', async () => {
    const pet = ['    Pet:', ...petSchema('oneOf').map((line) => `      ${line}`)];
    const composing = await derivePet(
      [
        "allOf: [{ $ref: '#/components/schemas/Pet' }, { type: object, properties: { note: { type: string } } }]",
      ],
      [...pets, ...pet],
      petConfig.replace(
        'models: { cat: Cat, dog: Dog }',
        'models: { cat: Cat, dog: Dog, pet: Pet }',
      ),
    );

    expect(composing).toEqual({ text: null, kind: TestValueKind.ambiguous });
  });
});

describe('a params object body with minProperties (T4)', () => {
  it('fills an optional body field in the required-only test when the body needs one', async () => {
    const specYaml = [
      'openapi: 3.0.3',
      'info: { title: Things API, version: 1.0.0 }',
      'paths:',
      '  /things:',
      '    post:',
      '      requestBody:',
      '        required: true',
      '        content:',
      '          application/json:',
      '            schema: { type: object, minProperties: 1, properties: { branch: { type: string }, tag: { type: string } } }',
      "      responses: { '204': { description: Done. } }",
    ].join('\n');
    const model = await buildInlineModel(specYaml, plainConfigYaml);
    const method = findMethod(model, 'create');

    expect(
      testValueDeriverService
        .selectParamsFields(
          method.parameters,
          method.paramsObjectConstraints,
          buildRequestContext(model, false),
        )
        .result.map(({ wireName }) => wireName),
    ).toEqual(['branch']);
  });
});

const omissionConfigYaml = [
  'organization: { name: acme }',
  'environments: { production: https://api.acme.example }',
  'targets:',
  '  typescript: { package_name: acme }',
  'resources:',
  '  things:',
  '    methods:',
  '      create: post /things',
  '      update: put /things',
  '',
].join('\n');

/**
 * A spec whose `create` body has an optional property with no valid value, and whose `update` body
 * requires one: `subnet`, a `oneOf` of two strings, which no string matches alone (U1).
 */
function buildOmissionSpec(subnetSchema: string): string {
  return [
    'openapi: 3.0.3',
    'info: { title: Things API, version: 1.0.0 }',
    'paths:',
    '  /things:',
    '    post:',
    '      requestBody:',
    '        required: true',
    '        content:',
    '          application/json:',
    '            schema:',
    '              type: object',
    '              required: [name]',
    `              properties: { name: { type: string }, subnet: ${subnetSchema} }`,
    "      responses: { '204': { description: Done. } }",
    '    put:',
    '      requestBody:',
    '        required: true',
    '        content:',
    '          application/json:',
    '            schema:',
    '              type: object',
    '              required: [subnet]',
    `              properties: { subnet: ${subnetSchema} }`,
    "      responses: { '204': { description: Done. } }",
  ].join('\n');
}

const ambiguousSubnet = '{ oneOf: [{ type: string }, { type: string }] }';

/** What the writer gives for a spec: the things test file, its warnings and its shapes. */
interface IWrittenThingsTests {
  /** The text of `things.test.ts`. */
  tests: string;
  /** `ITargetWriter.findWarnings`. */
  warnings: readonly ITargetWarning[];
  /** `ITargetWriter.findUnwritableShapes`. */
  shapes: readonly IUnwritableShape[];
}

/** Writes the SDK for a spec and returns the things test file, the warnings and the shapes. */
async function writeThingsTests(specYaml: string): Promise<IWrittenThingsTests> {
  const model = await buildInlineModel(specYaml, omissionConfigYaml);
  const { typeScriptWriter } = createTypescriptModule(modelNamingService);
  const files = await typeScriptWriter.write(model, {
    generatorVersion: '0.0.0-test',
    sdkJson: null,
    dependencyReleases: new Map(),
  });
  return {
    tests: files.find(({ path }) => path.endsWith('things.test.ts'))?.content ?? '',
    ...typeScriptWriter.inspect(model),
  };
}

describe('a test value with no valid derivation, through the writer (T11, D4)', () => {
  it('leaves an optional U1 property out of the all-params test, skips a test that requires one, and warns of each', async () => {
    const { tests, warnings, shapes } = await writeThingsTests(buildOmissionSpec(ambiguousSubnet));

    expect(shapes).toEqual([]);
    expect(tests).toContain("client.things.create({ name: 'name' })");
    expect(tests).not.toContain("subnet: 'subnet'");
    expect(tests).toContain(
      [
        '  // skipped: subnet is a oneOf value that may match UnionVariant0, UnionVariant1',
        "  test.skip('update: only required params', async () => {});",
      ].join('\n'),
    );
    const reason = 'subnet is a oneOf value that may match UnionVariant0, UnionVariant1';
    const subnetPointer = '/requestBody/content/application~1json/schema/properties/subnet';
    expect(warnings).toEqual([
      {
        code: 'Test/ValueOmitted',
        specPointer: `/paths/~1things/post${subnetPointer}`,
        description: `parameter subnet of method things.create: subnet is left out of the test with optional params, because ${reason}`,
      },
      {
        code: 'Test/ValueOmitted',
        specPointer: `/paths/~1things/put${subnetPointer}`,
        description: `parameter subnet of method things.update: the test is skipped, because ${reason}`,
      },
    ]);
  });
});

describe('a plain call whose body keywords need a field with no valid value, through the writer (task 474 fix round 2)', () => {
  it('skips the test with only required params when minProperties selects an ambiguous field, and warns of it', async () => {
    const { tests, warnings } = await writeThingsTests(
      buildOmissionSpec(ambiguousSubnet).replace(
        '              required: [name]',
        '              minProperties: 2\n              required: [name]',
      ),
    );
    const reason = 'subnet is a oneOf value that may match UnionVariant0, UnionVariant1';

    expect(tests).toContain(
      [
        `  // skipped: ${reason}`,
        "  test.skip('create: only required params', async () => {});",
      ].join('\n'),
    );
    expect(warnings.map(({ description }) => description)).toContain(
      `parameter subnet of method things.create: the test is skipped, because ${reason}`,
    );
  });
});

describe('object keywords no value satisfies, through the writer (ruling D2-c, D4)', () => {
  const specYaml = [
    'openapi: 3.0.3',
    'info: { title: Things API, version: 1.0.0 }',
    'paths:',
    '  /things:',
    '    post:',
    '      requestBody:',
    '        required: true',
    '        content:',
    '          application/json:',
    '            schema:',
    '              type: object',
    '              required: [name, target]',
    '              properties:',
    '                name: { type: string }',
    '                config: { type: object, minProperties: 2, properties: { mode: { type: string } } }',
    '                target:',
    '                  anyOf:',
    '                    - { type: object, required: [ips], properties: { host: { type: string } } }',
    '                    - { type: object, required: [url], properties: { url: { type: string } } }',
    "      responses: { '204': { description: Done. } }",
    '    put:',
    '      requestBody:',
    '        required: true',
    '        content:',
    '          application/json:',
    '            schema:',
    '              type: object',
    '              maxProperties: 1',
    '              required: [a, b]',
    '              properties: { a: { type: string }, b: { type: string } }',
    "      responses: { '204': { description: Done. } }",
  ].join('\n');

  it('leaves out an optional object below its minProperties, skips a body above its maxProperties, warns of each, and lets a union skip a variant whose required name is undeclared', async () => {
    const { tests, warnings, shapes } = await writeThingsTests(specYaml);

    expect(shapes).toEqual([]);
    expect(tests).toContain(
      "test('create: required and optional params', async () => {\n    await client.things.create({ name: 'name', target: { url: 'url' } });",
    );
    expect(tests).toContain(
      [
        '  // skipped: params is an object of at most 1 properties with more required',
        "  test.skip('update: only required params', async () => {});",
      ].join('\n'),
    );
    expect(warnings).toEqual([
      {
        code: 'Test/ValueOmitted',
        specPointer:
          '/paths/~1things/post/requestBody/content/application~1json/schema/properties/config',
        description:
          'parameter config of method things.create: config is left out of the test with optional params, because config is an object of at least 2 properties, more than it can be given',
      },
      {
        code: 'Test/ValueOmitted',
        specPointer: '/paths/~1things/put',
        description:
          'method things.update: the test is skipped, because params is an object of at most 1 properties with more required',
      },
    ]);
  });
});

describe('a union variant that holds a value with no derivation under required entries (D4, T2)', () => {
  it('skips that variant for the next clean one, with nothing left out, skipped or refused', async () => {
    const specYaml = [
      'openapi: 3.0.3',
      'info: { title: Things API, version: 1.0.0 }',
      'paths:',
      '  /things:',
      '    post:',
      '      requestBody:',
      '        required: true',
      '        content:',
      '          application/json:',
      '            schema:',
      '              type: object',
      '              required: [target]',
      '              properties:',
      '                target:',
      '                  anyOf:',
      '                    - type: object',
      '                      required: [cfg]',
      '                      properties: { cfg: { type: object, required: [x], properties: { y: { type: string } } } }',
      '                    - { type: object, required: [url], properties: { url: { type: string } } }',
      "      responses: { '204': { description: Done. } }",
    ].join('\n');

    const { tests, warnings, shapes } = await writeThingsTests(specYaml);

    expect(shapes).toEqual([]);
    expect(warnings).toEqual([]);
    expect(tests).toContain("await client.things.create({ target: { url: 'url' } });");
  });
});

describe('a list whose items have no valid value (D4 review I1)', () => {
  const openRules = [
    'type: array',
    'items:',
    '  oneOf: [{ type: object, properties: { a: { type: string } } }, { type: object, properties: { b: { type: string } } }]',
  ];

  it('is sent empty when it may be empty, and refuses nothing', async () => {
    const { text, refusals } = await renderBodyValue(openRules, false);

    expect(text).toBe('[]');
    expect(refusals).toEqual([]);
  });

  it('still has no value when it needs at least one item', async () => {
    const { text, refusals } = await renderBodyValue([...openRules, 'minItems: 1'], false);

    expect(text).toBeNull();
    expect(refusals).toEqual([]);
  });
});

describe('a oneOf value judged exclusive only by an entry pruning removes (D4 review M1)', () => {
  it('is judged again without that entry, so `{}`, which both variants take, is not sent as exclusive', async () => {
    const { text, refusals } = await renderBodyValue(
      [
        'oneOf:',
        '  - type: object',
        '    additionalProperties: { type: object, minProperties: 2, properties: { m: { type: string } } }',
        '  - { type: object, additionalProperties: false, properties: {} }',
      ],
      true,
    );

    expect(text).toBeNull();
    expect(refusals).toEqual([]);
  });
});

describe('a field kept only for an object keyword, whose value has none (D4 review M2)', () => {
  const omittedValue = '{ type: object, minProperties: 2, properties: { m: { type: string } } }';

  it('blocks its object rather than leaving the object below minProperties', async () => {
    const { text } = await renderBodyValue(
      ['type: object', 'minProperties: 1', `properties: { a: ${omittedValue} }`],
      true,
    );

    expect(text).toBeNull();
  });

  it('blocks its object rather than leaving the object with no required alternative', async () => {
    const { text } = await renderBodyValue(
      [
        'type: object',
        `properties: { a: ${omittedValue}, b: { type: string } }`,
        'oneOf: [{ required: [a] }, { required: [b] }]',
      ],
      true,
    );

    expect(text).toBeNull();
  });
});
