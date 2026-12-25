import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { ITargetWarning, IUnwritableShape } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { createTypescriptModule } from '../typescript.module.js';

const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);

/**
 * A config of one resource, `tails`, whose `create` posts to `/tails` and `update` puts to it.
 *
 * @param modelLines - the resource's `models` lines, if it declares any.
 */
const buildConfigYaml = (...modelLines: string[]): string =>
  [
    'organization: { name: acme }',
    'environments: { production: https://api.acme.example }',
    'targets:',
    '  typescript: { package_name: acme }',
    'resources:',
    '  tails:',
    ...modelLines,
    '    methods:',
    '      create: post /tails',
    '      update: put /tails',
    '',
  ].join('\n');

/** What the writer gives for a spec: the tails test file, its warnings and its shapes. */
interface IWrittenTailsTests {
  /** The text of `tails.test.ts`. */
  tests: string;
  /** The `Test/ValueOmitted` warnings of `ITargetWriter.inspect`. */
  warnings: readonly ITargetWarning[];
  /** The shapes of `ITargetWriter.inspect`. */
  shapes: readonly IUnwritableShape[];
}

/**
 * Builds the SDK model of a spec written inline through the real pipeline, with the tails config.
 *
 * @param specYaml - the whole spec.
 * @param configYaml - the whole config.
 * @returns the SDK model.
 */
async function buildTailsModel(specYaml: string, configYaml: string): Promise<ISdkModel> {
  const directory = mkdtempSync(join(tmpdir(), 'stainlex-test-omissions-'));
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

/** Writes the SDK for a spec and returns the tails test file, the warnings and the shapes. */
async function writeTailsTests(
  specYaml: string,
  configYaml: string = buildConfigYaml(),
): Promise<IWrittenTailsTests> {
  const model = await buildTailsModel(specYaml, configYaml);
  const { typeScriptWriter } = createTypescriptModule(modelNamingService);
  const files = await typeScriptWriter.write(model, {
    generatorVersion: '0.0.0-test',
    sdkJson: null,
    dependencyReleases: new Map(),
  });
  return {
    tests: files.find(({ path }) => path.endsWith('tails.test.ts'))?.content ?? '',
    ...typeScriptWriter.inspect(model),
  };
}

/** The pointer of a `tails` body property, for the operation given. */
const bodyPointer = (operation: string, wireName: string): string =>
  `/paths/~1tails/${operation}/requestBody/content/application~1json/schema/properties/${wireName}`;

describe('a recursive schema that is not a model, cut where it recurs (ruling D1-a)', () => {
  /**
   * `filters` is the benchmark's live-tail shape: a list of `FilterNode`, a union of a group that
   * lists `FilterNode` again and a leaf. `chain` is an object that requires itself, optional in the
   * `post` body and required in the `put` body.
   */
  const specYaml = [
    'openapi: 3.0.3',
    'info: { title: Tail API, version: 1.0.0 }',
    'paths:',
    '  /tails:',
    '    post:',
    '      requestBody:',
    '        required: true',
    '        content:',
    '          application/json:',
    '            schema:',
    '              type: object',
    '              properties:',
    "                filters: { type: array, items: { $ref: '#/components/schemas/FilterNode' } }",
    "                chain: { $ref: '#/components/schemas/Chain' }",
    "      responses: { '204': { description: Done. } }",
    '    put:',
    '      requestBody:',
    '        required: true',
    '        content:',
    '          application/json:',
    '            schema:',
    '              type: object',
    '              required: [chain]',
    "              properties: { chain: { $ref: '#/components/schemas/Chain' } }",
    "      responses: { '204': { description: Done. } }",
    'components:',
    '  schemas:',
    '    FilterNode:',
    '      anyOf:',
    '        - type: object',
    '          required: [kind, filters]',
    '          properties:',
    '            kind: { type: string, enum: [group] }',
    "            filters: { type: array, minItems: 1, items: { $ref: '#/components/schemas/FilterNode' } }",
    "        - $ref: '#/components/schemas/FilterLeaf'",
    '    FilterLeaf:',
    '      type: object',
    '      properties: { key: { type: string } }',
    '    Chain:',
    '      type: object',
    '      required: [next]',
    "      properties: { next: { $ref: '#/components/schemas/Chain' } }",
  ].join('\n');

  it('takes the next union variant, leaves an optional holder out, skips a test that requires one, and warns of each', async () => {
    const { tests, warnings, shapes } = await writeTailsTests(specYaml);

    expect(shapes).toEqual([]);
    expect(tests).toContain("await client.tails.create({ filters: [{ key: 'key' }] });");
    expect(tests).not.toContain("'filters'");
    expect(tests).toContain(
      [
        '  // skipped: next is a recursive schema cut where it recurs',
        "  test.skip('update: only required params', async () => {});",
      ].join('\n'),
    );
    const reason = 'next is a recursive schema cut where it recurs';
    expect(warnings).toEqual([
      {
        code: 'Test/ValueOmitted',
        specPointer: bodyPointer('post', 'chain'),
        description: `parameter chain of method tails.create: chain is left out of the test with optional params, because ${reason}`,
      },
      {
        code: 'Test/ValueOmitted',
        specPointer: bodyPointer('put', 'chain'),
        description: `parameter chain of method tails.update: the test is skipped, because ${reason}`,
      },
    ]);
  });
});

describe('an optional property whose type has no finite value (ruling D4-a)', () => {
  /** `Node` is a declared model whose optional `parent` is a `Node` again. */
  const specYaml = [
    'openapi: 3.0.3',
    'info: { title: Tail API, version: 1.0.0 }',
    'paths:',
    '  /tails:',
    '    post:',
    '      requestBody:',
    '        required: true',
    '        content:',
    '          application/json:',
    '            schema:',
    '              type: object',
    '              required: [node]',
    "              properties: { node: { $ref: '#/components/schemas/Node' } }",
    "      responses: { '204': { description: Done. } }",
    'components:',
    '  schemas:',
    '    Node:',
    '      type: object',
    '      required: [name]',
    "      properties: { name: { type: string }, parent: { $ref: '#/components/schemas/Node' } }",
  ].join('\n');

  it('is left out of the test with optional params with a warning, never silently', async () => {
    const { tests, warnings, shapes } = await writeTailsTests(
      specYaml,
      buildConfigYaml('    models: { node: Node }'),
    );

    expect(shapes).toEqual([]);
    expect(tests).toContain("await client.tails.create({ node: { name: 'name' } });");
    expect(warnings).toEqual([
      {
        code: 'Test/ValueOmitted',
        specPointer: '/components/schemas/Node',
        description:
          'model Node: parent is left out of the test with optional params, because parent is a value with no finite value, such as a model that contains itself',
      },
    ]);
  });
});

describe('object keywords no value satisfies, now omitted rather than refused (ruling D4-b)', () => {
  /**
   * `cfg` (optional, in `post`) needs `host` or `url`, which it does not declare (T5); `pair`
   * (required, in `put`) requires `a` and `b`, which its `not` forbids together (T6).
   */
  const specYaml = [
    'openapi: 3.0.3',
    'info: { title: Tail API, version: 1.0.0 }',
    'paths:',
    '  /tails:',
    '    post:',
    '      requestBody:',
    '        required: true',
    '        content:',
    '          application/json:',
    '            schema:',
    '              type: object',
    '              required: [name]',
    '              properties:',
    '                name: { type: string }',
    '                cfg:',
    '                  type: object',
    '                  properties: { mode: { type: string } }',
    '                  anyOf: [{ required: [host] }, { required: [url] }]',
    "      responses: { '204': { description: Done. } }",
    '    put:',
    '      requestBody:',
    '        required: true',
    '        content:',
    '          application/json:',
    '            schema:',
    '              type: object',
    '              required: [pair]',
    '              properties:',
    '                pair:',
    '                  type: object',
    '                  required: [a, b]',
    '                  properties: { a: { type: string }, b: { type: string } }',
    '                  not: { required: [a, b] }',
    "      responses: { '204': { description: Done. } }",
  ].join('\n');

  it('leaves out an optional object with no required alternative (T5) and skips a test whose required object completes a forbidden set (T6)', async () => {
    const { tests, warnings, shapes } = await writeTailsTests(specYaml);

    expect(shapes).toEqual([]);
    expect(tests).toContain("await client.tails.create({ name: 'name' });");
    expect(tests).toContain(
      [
        '  // skipped: pair is an object whose required a, b are forbidden together',
        "  test.skip('update: only required params', async () => {});",
      ].join('\n'),
    );
    expect(warnings).toEqual([
      {
        code: 'Test/ValueOmitted',
        specPointer: bodyPointer('post', 'cfg'),
        description:
          'parameter cfg of method tails.create: cfg is left out of the test with optional params, because cfg is an object that needs host, or url, which no property gives',
      },
      {
        code: 'Test/ValueOmitted',
        specPointer: bodyPointer('put', 'pair'),
        description:
          'parameter pair of method tails.update: the test is skipped, because pair is an object whose required a, b are forbidden together',
      },
    ]);
  });
});

describe('a query parameter whose value lists objects, which the runtime cannot encode (T15)', () => {
  /** `search` lists objects: optional in `post`, required in `put`. `tags` lists strings. */
  const specYaml = [
    'openapi: 3.0.3',
    'info: { title: Tail API, version: 1.0.0 }',
    'paths:',
    '  /tails:',
    '    post:',
    '      parameters:',
    '        - name: search',
    '          in: query',
    '          schema: { type: array, items: { type: object, properties: { field: { type: string } } } }',
    '        - { name: tags, in: query, schema: { type: array, items: { type: string } } }',
    "      responses: { '204': { description: Done. } }",
    '    put:',
    '      parameters:',
    '        - name: search',
    '          in: query',
    '          required: true',
    '          schema: { type: array, items: { type: object, properties: { field: { type: string } } } }',
    "      responses: { '204': { description: Done. } }",
  ].join('\n');

  it('leaves an optional one out, skips a test that requires one, and warns of each', async () => {
    const { tests, warnings, shapes } = await writeTailsTests(specYaml);

    expect(shapes).toEqual([]);
    expect(tests).toContain("await client.tails.create({ tags: ['tags'] });");
    expect(tests).not.toContain('search:');
    expect(tests).toContain(
      [
        '  // skipped: search is a list of objects, which a query string cannot encode',
        "  test.skip('update: only required params', async () => {});",
      ].join('\n'),
    );
    const reason = 'search is a list of objects, which a query string cannot encode';
    expect(warnings).toEqual([
      {
        code: 'Test/ValueOmitted',
        specPointer: '/paths/~1tails/post/parameters/0',
        description: `parameter search of method tails.create: search is left out of the test with optional params, because ${reason}`,
      },
      {
        code: 'Test/ValueOmitted',
        specPointer: '/paths/~1tails/put/parameters/0',
        description: `parameter search of method tails.update: the test is skipped, because ${reason}`,
      },
    ]);
  });
});

describe('an operation no mock answers with success (T16)', () => {
  /** `post` declares only errors; `put` is a `101` WebSocket upgrade. */
  const specYaml = [
    'openapi: 3.0.3',
    'info: { title: Tail API, version: 1.0.0 }',
    'paths:',
    '  /tails:',
    '    post:',
    "      responses: { '410': { description: Gone. }, '4XX': { description: Failed. } }",
    '    put:',
    "      responses: { '101': { description: Upgraded. }, '400': { description: Bad. } }",
  ].join('\n');

  it('generates both of its tests as skipped, with a reason, and warns once per operation', async () => {
    const { tests, warnings, shapes } = await writeTailsTests(specYaml);
    const errorsOnly = 'the operation is declared with no success response, so no mock answers it';
    const upgrade = 'the operation is a WebSocket upgrade (101), which no mock answers';

    expect(shapes).toEqual([]);
    for (const [method, reason] of [
      ['create', errorsOnly],
      ['update', upgrade],
    ]) {
      for (const title of ['only required params', 'required and optional params']) {
        expect(tests).toContain(
          [`  // skipped: ${reason}`, `  test.skip('${method}: ${title}', async () => {});`].join(
            '\n',
          ),
        );
      }
    }
    expect(warnings).toEqual([
      {
        code: 'Test/ValueOmitted',
        specPointer: '/paths/~1tails/post',
        description: `method tails.create: the test is skipped, because ${errorsOnly}`,
      },
      {
        code: 'Test/ValueOmitted',
        specPointer: '/paths/~1tails/put',
        description: `method tails.update: the test is skipped, because ${upgrade}`,
      },
    ]);
  });
});

describe('an operation whose response is read as a stream (F14, M2b task 73)', () => {
  /** `post` answers JSON Lines (MB-1), which the mock has no serializer for; `put` answers 204. */
  const specYaml = [
    'openapi: 3.0.3',
    'info: { title: Tail API, version: 1.0.0 }',
    'paths:',
    '  /tails:',
    '    post:',
    "      responses: { '200': { description: Lines., content: { application/x-jsonl: { schema: { type: object } } } } }",
    '    put:',
    "      responses: { '204': { description: Done. } }",
  ].join('\n');

  it('generates the stream tests as skipped, keeping their calls, with a reason, and keeps the others', async () => {
    const { tests, warnings, shapes } = await writeTailsTests(specYaml);
    const reason = 'the operation is a stream (application/x-jsonl), which the mock cannot serve';

    expect(shapes).toEqual([]);
    expect(tests).toContain(
      [
        `  // skipped: ${reason}`,
        "  test.skip('create: only required params', async () => {",
        '    await client.tails.create();',
      ].join('\n'),
    );
    expect(tests).toContain("test('update: only required params', async () => {");
    expect(warnings).toEqual([
      {
        code: 'Test/ValueOmitted',
        specPointer: '/paths/~1tails/post',
        description: `method tails.create: the test is skipped, because ${reason}`,
      },
    ]);
  });
});

describe('an operation whose only security alternative is `{}`, no authentication (T17, ruling I1)', () => {
  /** `post` needs no authentication; `put` accepts a bearer token or none. */
  const specYaml = [
    'openapi: 3.0.3',
    'info: { title: Tail API, version: 1.0.0 }',
    'paths:',
    '  /tails:',
    '    post:',
    '      security: [{}]',
    "      responses: { '204': { description: Done. } }",
    '    put:',
    '      security: [{}, { bearer: [] }]',
    "      responses: { '204': { description: Done. } }",
    'components:',
    '  securitySchemes:',
    '    bearer: { type: http, scheme: bearer }',
  ].join('\n');

  it('generates its tests as skipped, with a reason and a warning, and keeps testing an optional-auth operation', async () => {
    const { tests, warnings, shapes } = await writeTailsTests(
      specYaml,
      buildConfigYaml().replace(
        'targets:',
        'client_settings:\n  opts:\n    token: { type: string, auth: { security_scheme: bearer } }\ntargets:',
      ),
    );
    const reason =
      'the operation is one with no authentication (its only security alternative is {}), while the test client sends credentials';

    expect(shapes).toEqual([]);
    expect(tests).toContain(
      [
        `  // skipped: ${reason}`,
        "  test.skip('create: only required params', async () => {});",
      ].join('\n'),
    );
    expect(tests).toContain("test('update: only required params', async () => {");
    expect(warnings).toEqual([
      {
        code: 'Test/ValueOmitted',
        specPointer: '/paths/~1tails/post',
        description: `method tails.create: the test is skipped, because ${reason}`,
      },
    ]);
  });
});

describe('a recursion cut on a union variant or an allOf $ref (ruling D1-a, review I2)', () => {
  /** `pick`'s cycle closes on a union variant of `B`; `part`'s on the `allOf` `$ref` of `D`. */
  const specYaml = [
    'openapi: 3.0.3',
    'info: { title: Tail API, version: 1.0.0 }',
    'paths:',
    '  /tails:',
    '    post:',
    '      requestBody:',
    '        required: true',
    '        content:',
    '          application/json:',
    '            schema:',
    '              type: object',
    '              required: [name]',
    '              properties:',
    '                name: { type: string }',
    "                pick: { $ref: '#/components/schemas/A' }",
    "                part: { $ref: '#/components/schemas/C' }",
    "      responses: { '204': { description: Done. } }",
    'components:',
    '  schemas:',
    "    A: { anyOf: [{ $ref: '#/components/schemas/B' }, { type: string }] }",
    "    B: { anyOf: [{ $ref: '#/components/schemas/A', nullable: true }, { type: integer }] }",
    '    C:',
    '      type: object',
    '      properties: { x: { type: string } }',
    "      allOf: [{ $ref: '#/components/schemas/D' }]",
    '    D:',
    '      type: object',
    '      properties: { y: { type: string } }',
    "      allOf: [{ $ref: '#/components/schemas/C' }]",
  ].join('\n');

  it('takes the next variant past a cut variant, and leaves out an object composed with a cut', async () => {
    const { tests, warnings, shapes } = await writeTailsTests(specYaml);

    expect(shapes).toEqual([]);
    expect(tests).toContain("await client.tails.create({ name: 'name', pick: 0 });");
    expect(warnings).toEqual([
      {
        code: 'Test/ValueOmitted',
        specPointer: bodyPointer('post', 'part'),
        description:
          'parameter part of method tails.create: part is left out of the test with optional params, because unmerged is a recursive schema cut where it recurs',
      },
    ]);
  });
});

describe('a required nullable property whose type has no finite value (D4b known gap)', () => {
  /**
   * `Node` and `Leaf` each require `parent`, a nullable union of `Node` and `Leaf`. Inside `Leaf`,
   * both variants are models already being filled, so `parent` has no finite value.
   */
  const specYaml = [
    'openapi: 3.0.3',
    'info: { title: Tail API, version: 1.0.0 }',
    'paths:',
    '  /tails:',
    '    post:',
    '      requestBody:',
    '        required: true',
    '        content:',
    '          application/json:',
    '            schema:',
    '              type: object',
    '              required: [node]',
    "              properties: { node: { $ref: '#/components/schemas/Node' } }",
    "      responses: { '204': { description: Done. } }",
    'components:',
    '  schemas:',
    '    Node:',
    '      type: object',
    '      required: [name, parent]',
    '      properties:',
    '        name: { type: string }',
    '        parent:',
    '          nullable: true',
    "          anyOf: [{ $ref: '#/components/schemas/Node' }, { $ref: '#/components/schemas/Leaf' }]",
    '    Leaf:',
    '      type: object',
    '      required: [kind, parent]',
    '      properties:',
    '        kind: { type: string, enum: [leaf] }',
    '        parent:',
    '          nullable: true',
    "          anyOf: [{ $ref: '#/components/schemas/Node' }, { $ref: '#/components/schemas/Leaf' }]",
  ].join('\n');

  it('is written as null rather than dropped', async () => {
    const { tests, warnings, shapes } = await writeTailsTests(
      specYaml,
      buildConfigYaml('    models: { node: Node, leaf: Leaf }'),
    );

    expect(shapes).toEqual([]);
    expect(warnings).toEqual([]);
    expect(tests).toContain(
      "await client.tails.create({ node: { name: 'name', parent: { kind: 'leaf', parent: null } } });",
    );
  });
});

describe('a query parameter whose object holds a list of objects (T15, D4b known gap)', () => {
  /** `filter` holds `rules`, a list of objects; `meta` holds `tags`, a list of strings. */
  const specYaml = [
    'openapi: 3.0.3',
    'info: { title: Tail API, version: 1.0.0 }',
    'paths:',
    '  /tails:',
    '    post:',
    '      parameters:',
    '        - name: filter',
    '          in: query',
    '          schema:',
    '            type: object',
    '            properties:',
    '              rules: { type: array, items: { type: object, properties: { field: { type: string } } } }',
    '        - name: meta',
    '          in: query',
    '          schema: { type: object, properties: { tags: { type: array, items: { type: string } } } }',
    "      responses: { '204': { description: Done. } }",
  ].join('\n');

  it('leaves it out as the runtime would refuse it, and keeps an object holding a list of strings', async () => {
    const { tests, warnings, shapes } = await writeTailsTests(specYaml);

    expect(shapes).toEqual([]);
    expect(tests).toContain("await client.tails.create({ meta: { tags: ['tags'] } });");
    expect(warnings).toEqual([
      {
        code: 'Test/ValueOmitted',
        specPointer: '/paths/~1tails/post/parameters/0',
        description:
          'parameter filter of method tails.create: filter is left out of the test with optional params, because filter is a list of objects, which a query string cannot encode',
      },
    ]);
  });
});

describe('a model-level omission reached by two operations (review M1)', () => {
  /** Both `post` and `put` send `Node`, whose optional `parent` is a `Node` again. */
  const nodeBody = [
    '      requestBody:',
    '        required: true',
    '        content:',
    '          application/json:',
    '            schema:',
    '              type: object',
    '              required: [node]',
    "              properties: { node: { $ref: '#/components/schemas/Node' } }",
    "      responses: { '204': { description: Done. } }",
  ];
  const specYaml = [
    'openapi: 3.0.3',
    'info: { title: Tail API, version: 1.0.0 }',
    'paths:',
    '  /tails:',
    '    post:',
    ...nodeBody,
    '    put:',
    ...nodeBody,
    'components:',
    '  schemas:',
    '    Node:',
    '      type: object',
    '      required: [name]',
    "      properties: { name: { type: string }, parent: { $ref: '#/components/schemas/Node' } }",
  ].join('\n');

  it('warns once for the model, not once per operation', async () => {
    const { warnings } = await writeTailsTests(
      specYaml,
      buildConfigYaml('    models: { node: Node }'),
    );

    expect(warnings.map(({ specPointer }) => specPointer)).toEqual(['/components/schemas/Node']);
  });
});

describe('the operations T16 keeps (review M2)', () => {
  /** A spec whose `post` and `put` declare the response statuses given. */
  const buildStatusSpec = (postStatuses: string, putStatuses: string): string =>
    [
      'openapi: 3.0.3',
      'info: { title: Tail API, version: 1.0.0 }',
      'paths:',
      '  /tails:',
      '    post:',
      `      responses: { ${postStatuses} }`,
      '    put:',
      `      responses: { ${putStatuses} }`,
    ].join('\n');

  it.each([
    [
      'default only, and the 2XX range',
      'default: { description: Any. }',
      "'2XX': { description: Fine. }",
    ],
    [
      'a 101 beside a 2xx, and a 204 beside errors',
      "'101': { description: Upgraded. }, '200': { description: Fine. }",
      "'204': { description: Done. }, '410': { description: Gone. }",
    ],
  ])('keeps the tests of %s', async (_case, postStatuses, putStatuses) => {
    const { tests, warnings } = await writeTailsTests(buildStatusSpec(postStatuses, putStatuses));

    expect(tests).not.toContain('test.skip');
    expect(warnings).toEqual([]);
  });
});

describe('a not of forbidden alternatives leaves each forbidden property out of the value (ruling R2, 2026-11-06)', () => {
  const specYaml = [
    'openapi: 3.0.3',
    'info: { title: Tail API, version: 1.0.0 }',
    'paths:',
    '  /tails:',
    '    post:',
    '      requestBody:',
    '        required: true',
    '        content:',
    '          application/json:',
    '            schema:',
    '              type: object',
    '              required: [caching]',
    '              properties:',
    '                caching:',
    '                  type: object',
    '                  required: [disabled]',
    '                  properties:',
    '                    disabled: { enum: [true] }',
    '                    max_age: { type: integer, nullable: true }',
    '                    stale_while_revalidate: { type: integer, nullable: true }',
    '                  not:',
    '                    anyOf:',
    '                      - { type: object, required: [max_age], properties: { max_age: { type: integer } } }',
    '                      - { type: object, required: [stale_while_revalidate], properties: { stale_while_revalidate: { type: integer } } }',
    "      responses: { '204': { description: Done. } }",
  ].join('\n');

  it('writes the required and the optional params tests with neither max_age nor stale_while_revalidate', async () => {
    const { tests } = await writeTailsTests(specYaml);

    expect(tests).toContain('caching: { disabled: true }');
    expect(tests).not.toContain('max_age');
    expect(tests).not.toContain('stale_while_revalidate');
  });
});

/** The spec's `openapi`, `info` and the start of `paths`, up to `/tails:`. */
const tailsSpecHeader = [
  'openapi: 3.0.3',
  'info: { title: Tail API, version: 1.0.0 }',
  'paths:',
  '  /tails:',
];

/** The `components` of a string composed with an object part, `StringAndObject`. */
const stringAndObjectComponent = [
  'components:',
  '  schemas:',
  '    StringAndObject:',
  '      allOf:',
  '        - { type: string }',
  '        - { type: object, properties: { unit: { type: string } } }',
];

describe('a scalar composed with an object part has no valid derivation (F35, task 124)', () => {
  /**
   * `code` is a string composed with an object; it is optional in the `post` body and required in the
   * `put` body.
   */
  const specYaml = [
    ...tailsSpecHeader,
    '    post:',
    '      requestBody:',
    '        required: true',
    '        content:',
    '          application/json:',
    '            schema:',
    '              type: object',
    '              required: [name]',
    '              properties:',
    '                name: { type: string }',
    "                code: { $ref: '#/components/schemas/StringAndObject' }",
    "                pick: { anyOf: [{ $ref: '#/components/schemas/StringAndObject' }, { type: integer }] }",
    "                items: { type: array, items: { $ref: '#/components/schemas/StringAndObject' } }",
    "      responses: { '204': { description: Done. } }",
    '    put:',
    '      requestBody:',
    '        required: true',
    '        content:',
    '          application/json:',
    '            schema:',
    '              type: object',
    '              required: [code]',
    "              properties: { code: { $ref: '#/components/schemas/StringAndObject' } }",
    "      responses: { '204': { description: Done. } }",
    ...stringAndObjectComponent,
  ].join('\n');

  it('a string allOf an object part omits the value with Test/ValueOmitted', async () => {
    const { tests, warnings, shapes } = await writeTailsTests(specYaml);

    expect(shapes).toEqual([]);
    // The union takes its next variant and the list may be empty, so neither value is lost: no warning.
    expect(tests).toContain("await client.tails.create({ name: 'name', items: [], pick: 0 });");
    expect(tests).not.toContain('unit');
    expect(tests).toContain("test.skip('update: only required params'");
    const reason =
      'code is a composition no one value satisfies (a scalar is composed with an object, array, union or model part)';
    expect(warnings).toEqual([
      {
        code: 'Test/ValueOmitted',
        specPointer: bodyPointer('post', 'code'),
        description: `parameter code of method tails.create: code is left out of the test with optional params, because ${reason}`,
      },
      {
        code: 'Test/ValueOmitted',
        specPointer: bodyPointer('put', 'code'),
        description: `parameter code of method tails.update: the test is skipped, because ${reason}`,
      },
    ]);
  });
});

describe('a required property that refers back to a model being filled (F35, task 124)', () => {
  /** `Node` is a declared model whose required `parent` is a `Node` again, optional in the body. */
  const specYaml = [
    ...tailsSpecHeader,
    '    post:',
    '      requestBody:',
    '        required: true',
    '        content:',
    '          application/json:',
    '            schema:',
    '              type: object',
    '              required: [name]',
    '              properties:',
    '                name: { type: string }',
    "                node: { $ref: '#/components/schemas/Node' }",
    "      responses: { '204': { description: Done. } }",
    'components:',
    '  schemas:',
    '    Node:',
    '      type: object',
    '      required: [name, parent]',
    "      properties: { name: { type: string }, parent: { $ref: '#/components/schemas/Node' } }",
  ].join('\n');

  it('a required self-reference warns', async () => {
    const { tests, warnings, shapes } = await writeTailsTests(
      specYaml,
      buildConfigYaml('    models: { node: Node }'),
    );

    expect(shapes).toEqual([]);
    expect(tests).toContain("await client.tails.create({ name: 'name' });");
    expect(warnings).toEqual([
      {
        code: 'Test/ValueOmitted',
        specPointer: '/components/schemas/Node',
        description:
          'model Node: node is left out of the test with optional params, because parent is a value with no finite value, such as a model that contains itself',
      },
    ]);
  });
});

describe('a scalar composition only a request body composes (F35, task 124)', () => {
  /** The `post` body is itself a string composed with an object; no parameter or model holds it. */
  const specYaml = [
    ...tailsSpecHeader,
    '    post:',
    '      requestBody:',
    '        required: true',
    '        content:',
    '          application/json:',
    '            schema:',
    '              allOf:',
    '                - { type: string }',
    '                - { type: object, properties: { unit: { type: string } } }',
    "      responses: { '204': { description: Done. } }",
  ].join('\n');

  it('a body-only scalar composition is recorded', async () => {
    const { tests, warnings, shapes } = await writeTailsTests(specYaml);

    expect(shapes).toEqual([]);
    expect(tests).toContain("test.skip('create: only required params', async () => {});");
    expect(tests).not.toContain('unit');
    expect(warnings).toEqual([
      {
        code: 'Test/ValueOmitted',
        specPointer: '/paths/~1tails/post/requestBody/content/application~1json/schema',
        description:
          'parameter body of method tails.create: the test is skipped, because body is a composition no one value satisfies (a scalar is composed with an object, array, union or model part)',
      },
    ]);
  });
});
