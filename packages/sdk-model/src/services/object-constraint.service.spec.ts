import { describe, expect, it } from 'vitest';

import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IMethodModel } from '../interfaces/i-method-model.js';
import type { IModelDefinition } from '../interfaces/i-model-definition.js';
import type { TypeReference } from '../interfaces/i-type-reference.js';
import { buildInlineSdkModel, type IInlineBuild } from './sdk-model-build.spec-support.js';

/** The `info` block every spec here shares. */
const specHeader = ['openapi: 3.0.3', 'info: { title: Keywords API, version: 1.0.0 }'];

/** A config of one resource whose `create` posts to `/things`, declaring `models` when given. */
function buildConfig(models = ''): string {
  return [
    'organization: { name: acme }',
    'environments: { production: https://api.acme.example }',
    'targets:',
    '  typescript: { package_name: acme }',
    'resources:',
    '  things:',
    ...(models === '' ? [] : [`    models: { ${models} }`]),
    '    methods:',
    '      create: post /things',
    '',
  ].join('\n');
}

/** A spec whose `POST /things` body is `bodySchema`, with `components` after it. */
function buildSpec(bodySchema: string, components: readonly string[]): string {
  return [
    ...specHeader,
    'paths:',
    '  /things:',
    '    post:',
    '      requestBody:',
    '        required: true',
    '        content:',
    `          application/json: { schema: ${bodySchema} }`,
    "      responses: { '204': { description: Done. } }",
    'components:',
    '  schemas:',
    ...components,
  ].join('\n');
}

/** Finds `things.create`. */
function findCreate(build: IInlineBuild): IMethodModel {
  const method = build.model.resources[0]?.methods.find(({ name }) => name === 'create');
  if (method === undefined) {
    throw new Error('things.create was not built');
  }
  return method;
}

/** Finds a declared model by name. */
function findModel(build: IInlineBuild, name: string): IModelDefinition {
  const model = build.model.models.find((candidate) => candidate.name === name);
  if (model === undefined) {
    throw new Error(`${name} was not built`);
  }
  return model;
}

/** Lists the property names of an object type, or none for any other type. */
function listPropertyNames(type: TypeReference | undefined): readonly string[] {
  return type?.kind === TypeReferenceKind.object
    ? type.properties.map(({ wireName }) => wireName)
    : [];
}

/**
 * The components of a `Thing` whose `id` is read-only by an `allOf` entry beside its `$ref`, and whose
 * `version` and `child.key` name a shared `readOnly` component.
 */
const readOnlyComponents = [
  '    Thing:',
  '      type: object',
  '      required: [id, name]',
  '      properties:',
  "        id: { allOf: [{ $ref: '#/components/schemas/ThingId' }, { readOnly: true, type: string }] }",
  "        version: { $ref: '#/components/schemas/Version' }",
  '        name: { type: string }',
  '        child:',
  '          type: object',
  '          properties:',
  "            key: { $ref: '#/components/schemas/Version' }",
  '            note: { type: string }',
  '    ThingId: { type: string, pattern: "^[0-9a-f]{32}$" }',
  '    Version: { type: string, readOnly: true }',
];

describe('readOnly on the property or beside its $ref, never through it (T3, ruling 2026-11-05)', () => {
  it('leaves out a property readOnly beside its $ref, and keeps one whose $ref target alone is readOnly, at every depth', async () => {
    const build = await buildInlineSdkModel(
      buildSpec("{ $ref: '#/components/schemas/Thing' }", readOnlyComponents),
      buildConfig(),
    );
    const create = findCreate(build);

    expect(create.parameters.map(({ wireName }) => wireName)).toEqual(['name', 'child', 'version']);
    const child = create.parameters.find(({ wireName }) => wireName === 'child');
    expect(listPropertyNames(child?.type)).toEqual(['key', 'note']);
  });

  it('keeps them in a declared model, and marks only the one readOnly beside its $ref', async () => {
    const build = await buildInlineSdkModel(
      buildSpec("{ $ref: '#/components/schemas/Thing' }", readOnlyComponents),
      buildConfig('thing: Thing'),
    );
    const thing = findModel(build, 'Thing');

    expect(thing.properties.map(({ wireName, isReadOnly }) => [wireName, isReadOnly])).toEqual([
      ['id', true],
      ['name', false],
      ['child', false],
      ['version', false],
    ]);
  });
});

/** The type of `things.create`'s parameter of a wire name. */
function findParameterType(build: IInlineBuild, wireName: string): TypeReference | undefined {
  return findCreate(build).parameters.find((parameter) => parameter.wireName === wireName)?.type;
}

/** Lists each property of an object type as its name and whether it is required. */
function listRequiredFlags(
  type: TypeReference | undefined,
): ReadonlyArray<readonly [string, boolean]> {
  return type?.kind === TypeReferenceKind.object
    ? type.properties.map(({ wireName, isRequired }) => [wireName, isRequired] as const)
    : [];
}

describe('readOnly written on an allOf entry that holds the $ref (D2 n5)', () => {
  it('leaves the property out of a request, as readOnly on its own node beside the $ref does', async () => {
    const build = await buildInlineSdkModel(
      buildSpec(
        "{ type: object, properties: { a: { allOf: [{ $ref: '#/components/schemas/Id', readOnly: true }] }, b: { $ref: '#/components/schemas/Id', readOnly: true }, c: { type: string } } }",
        ['    Id: { type: string }'],
      ),
      buildConfig(),
    );

    expect(findCreate(build).parameters.map(({ wireName }) => wireName)).toEqual(['c']);
  });
});

describe('readOnly in a response (T3)', () => {
  it('keeps a property readOnly beside its $ref in a response type', async () => {
    const spec = [
      ...specHeader,
      'paths:',
      '  /things:',
      '    get:',
      '      responses:',
      "        '200':",
      '          description: The thing.',
      '          content:',
      '            application/json:',
      '              schema:',
      '                type: object',
      "                properties: { id: { allOf: [{ $ref: '#/components/schemas/Id' }, { readOnly: true }] }, name: { type: string } }",
      'components:',
      '  schemas:',
      '    Id: { type: string }',
    ].join('\n');
    const build = await buildInlineSdkModel(
      spec,
      buildConfig().replace('create: post /things', 'list: get /things'),
    );
    const list = build.model.resources[0]?.methods.find(({ name }) => name === 'list');

    expect(listPropertyNames(list?.responseType ?? undefined)).toEqual(['id', 'name']);
  });
});

describe('keywords beside compositions (T2)', () => {
  it('a lone allOf keeps the scalar keywords beside it, the strictest winning', async () => {
    const build = await buildInlineSdkModel(
      buildSpec(
        "{ type: object, required: [account], properties: { account: { $ref: '#/components/schemas/AccountId' } } }",
        [
          "    AccountId: { allOf: [{ $ref: '#/components/schemas/Identifier' }], minLength: 32 }",
          '    Identifier: { type: string, maxLength: 32, minLength: 1 }',
        ],
      ),
      buildConfig(),
    );

    expect(findParameterType(build, 'account')).toMatchObject({
      kind: TypeReferenceKind.primitive,
      constraints: { minLength: 32, maxLength: 32 },
    });
  });

  it('reports a pattern beside a lone allOf entry with a different one, keeping the entry pattern (I1)', async () => {
    const build = await buildInlineSdkModel(
      buildSpec(
        "{ type: object, required: [account], properties: { account: { $ref: '#/components/schemas/AccountId' } } }",
        [
          "    AccountId: { allOf: [{ $ref: '#/components/schemas/Identifier' }], pattern: '^[a-f]+$' }",
          "    Identifier: { type: string, pattern: '^[0-9]+$' }",
        ],
      ),
      buildConfig(),
    );

    expect(findParameterType(build, 'account')).toMatchObject({
      constraints: { pattern: '^[0-9]+$' },
    });
    expect(
      build.diagnostics
        .filter(({ code }) => code === 'Schema/SiblingKeywordNotApplied')
        .map(({ location }) => location.spec?.jsonPointer),
    ).toEqual(['/components/schemas/AccountId']);
  });

  it('a required beside a lone allOf requires the entry properties', async () => {
    const build = await buildInlineSdkModel(
      buildSpec(
        "{ type: object, properties: { posts: { type: array, items: { $ref: '#/components/schemas/CreatePost' } } } }",
        [
          "    CreatePost: { allOf: [{ $ref: '#/components/schemas/Post' }], required: [title] }",
          '    Post: { type: object, properties: { title: { type: string }, note: { type: string } } }',
        ],
      ),
      buildConfig(),
    );
    const posts = findParameterType(build, 'posts');

    expect(
      listRequiredFlags(posts?.kind === TypeReferenceKind.array ? posts.items : undefined),
    ).toEqual([
      ['title', true],
      ['note', false],
    ]);
  });

  it('a required beside a oneOf requires every object variant and the one entry it collapses to', async () => {
    const build = await buildInlineSdkModel(
      buildSpec(
        "{ type: object, properties: { pair: { $ref: '#/components/schemas/Pair' }, single: { $ref: '#/components/schemas/Single' } } }",
        [
          "    Pair: { oneOf: [{ $ref: '#/components/schemas/Url' }, { $ref: '#/components/schemas/Host' }], required: [target] }",
          "    Single: { oneOf: [{ $ref: '#/components/schemas/Url' }], required: [target] }",
          '    Url: { type: object, title: Url, properties: { target: { type: string }, url: { type: string } } }',
          '    Host: { type: object, title: Host, properties: { target: { type: string }, host: { type: string } } }',
        ],
      ),
      buildConfig(),
    );
    const pair = findParameterType(build, 'pair');

    expect(
      pair?.kind === TypeReferenceKind.union
        ? pair.variants.map(({ type }) => listRequiredFlags(type))
        : [],
    ).toEqual([
      [
        ['target', true],
        ['url', false],
      ],
      [
        ['target', true],
        ['host', false],
      ],
    ]);
    expect(listRequiredFlags(findParameterType(build, 'single'))).toEqual([
      ['target', true],
      ['url', false],
    ]);
  });

  it('records a sibling required name as undeclared on each variant that lacks it, not on the others (I3)', async () => {
    const build = await buildInlineSdkModel(
      buildSpec(
        "{ type: object, properties: { pair: { $ref: '#/components/schemas/Pair' }, mixed: { $ref: '#/components/schemas/Mixed' } } }",
        [
          "    Pair: { oneOf: [{ $ref: '#/components/schemas/Url' }, { $ref: '#/components/schemas/Host' }], required: [target] }",
          '    Mixed:',
          '      type: object',
          '      required: [target]',
          '      properties: { note: { type: string } }',
          "      oneOf: [{ $ref: '#/components/schemas/Url' }, { $ref: '#/components/schemas/Host' }]",
          '    Url: { type: object, title: Url, properties: { target: { type: string }, url: { type: string } } }',
          '    Host: { type: object, title: Host, properties: { host: { type: string } } }',
        ],
      ),
      buildConfig(),
    );
    const listUndeclared = (type: TypeReference | undefined): ReadonlyArray<readonly string[]> =>
      type?.kind === TypeReferenceKind.union
        ? type.variants.map(({ type: variant }) =>
            variant.kind === TypeReferenceKind.object
              ? (variant.objectConstraints?.undeclaredRequired ?? [])
              : [],
          )
        : [];
    const mixed = findParameterType(build, 'mixed');

    expect(listUndeclared(findParameterType(build, 'pair'))).toEqual([[], ['target']]);
    expect(
      listUndeclared(mixed?.kind === TypeReferenceKind.object ? mixed.unmergedTypes[0] : undefined),
    ).toEqual([[], ['target']]);
  });

  it('a name one referenced allOf entry requires and another entry declares is required', async () => {
    const build = await buildInlineSdkModel(
      buildSpec("{ $ref: '#/components/schemas/Config' }", [
        "    Config: { allOf: [{ $ref: '#/components/schemas/Base' }, { type: object, properties: { tools: { type: object, additionalProperties: true } } }] }",
        '    Base: { type: object, required: [name, tools], properties: { name: { type: string } } }',
      ]),
      buildConfig(),
    );

    expect(
      findCreate(build).parameters.map(({ wireName, isRequired }) => [wireName, isRequired]),
    ).toEqual([
      ['name', true],
      ['tools', true],
    ]);
  });

  it('records a required name no property declares, and adds no property', async () => {
    const build = await buildInlineSdkModel(
      buildSpec(
        '{ type: object, properties: { endpoint: { type: object, required: [name, ips], properties: { name: { type: string } } } } }',
        ['    Unused: { type: string }'],
      ),
      buildConfig(),
    );
    const endpoint = findParameterType(build, 'endpoint');

    expect(listPropertyNames(endpoint)).toEqual(['name']);
    expect(endpoint).toMatchObject({ objectConstraints: { undeclaredRequired: ['ips'] } });
  });
});

describe('object keywords carried for test values (T4, T5, T6)', () => {
  it('carries minProperties and maxProperties, on a nested object and on the body params', async () => {
    const build = await buildInlineSdkModel(
      buildSpec(
        '{ type: object, minProperties: 1, properties: { repo: { type: object, minProperties: 1, maxProperties: 2, properties: { branch: { type: string } } } } }',
        ['    Unused: { type: string }'],
      ),
      buildConfig(),
    );

    expect(findCreate(build).paramsObjectConstraints).toMatchObject({
      minProperties: 1,
      maxProperties: null,
    });
    expect(findParameterType(build, 'repo')).toMatchObject({
      objectConstraints: { minProperties: 1, maxProperties: 2 },
    });
  });

  it('reads a oneOf or anyOf of entries that only list required names as alternative required sets', async () => {
    const build = await buildInlineSdkModel(
      buildSpec("{ type: object, properties: { mail: { $ref: '#/components/schemas/Mail' } } }", [
        '    Mail:',
        '      type: object',
        '      properties: { to: { type: string }, cc: { type: string }, text: { type: string }, html: { type: string } }',
        '      allOf:',
        '        - anyOf: [{ type: object, required: [to] }, { type: object, required: [cc] }]',
        '        - oneOf: [{ required: [text] }, { required: [html] }]',
      ]),
      buildConfig(),
    );

    expect(findParameterType(build, 'mail')).toMatchObject({
      objectConstraints: {
        requiredAlternatives: [
          { alternatives: [['to'], ['cc']], isExclusive: false },
          { alternatives: [['text'], ['html']], isExclusive: true },
        ],
      },
    });
  });

  it('adds no union part for a oneOf or anyOf of untyped required-only entries, beside the fields or in an allOf entry (D2-e)', async () => {
    const build = await buildInlineSdkModel(
      buildSpec(
        "{ type: object, properties: { build: { $ref: '#/components/schemas/Build' }, mail: { $ref: '#/components/schemas/Mail' } } }",
        [
          '    Build:',
          '      type: object',
          '      properties: { branch: { type: string }, commit_hash: { type: string } }',
          '      anyOf: [{ required: [commit_hash] }, { required: [branch] }]',
          '    Mail:',
          '      type: object',
          '      properties: { text: { type: string }, html: { type: string } }',
          '      allOf: [{ oneOf: [{ required: [text] }, { required: [html] }] }]',
        ],
      ),
      buildConfig(),
    );

    expect([findParameterType(build, 'build'), findParameterType(build, 'mail')]).toMatchObject([
      {
        unmergedTypes: [],
        objectConstraints: {
          requiredAlternatives: [
            { alternatives: [['commit_hash'], ['branch']], isExclusive: false },
          ],
        },
      },
      {
        unmergedTypes: [],
        objectConstraints: {
          requiredAlternatives: [{ alternatives: [['text'], ['html']], isExclusive: true }],
        },
      },
    ]);
  });

  it('marks an object closed by its own additionalProperties: false or a merged allOf entry’s, and not otherwise (D3 I3)', async () => {
    const build = await buildInlineSdkModel(
      buildSpec(
        "{ type: object, properties: { own: { $ref: '#/components/schemas/Own' }, merged: { $ref: '#/components/schemas/Merged' }, open: { $ref: '#/components/schemas/Open' } } }",
        [
          '    Own: { type: object, additionalProperties: false, properties: { a: { type: string } } }',
          '    Merged: { allOf: [{ type: object, additionalProperties: false, properties: { a: { type: string } } }, { type: object, properties: { b: { type: string } } }] }',
          '    Open: { type: object, properties: { a: { type: string } } }',
        ],
      ),
      buildConfig(),
    );

    expect(['own', 'merged', 'open'].map((name) => findParameterType(build, name))).toMatchObject([
      { isClosed: true },
      { isClosed: true },
      { isClosed: false },
    ]);
  });

  it('reads not: {required} as a forbidden set, on a variant and in an allOf entry', async () => {
    const build = await buildInlineSdkModel(
      buildSpec(
        "{ type: object, properties: { page: { $ref: '#/components/schemas/Page' }, origin: { $ref: '#/components/schemas/Origin' } } }",
        [
          '    Page:',
          '      oneOf:',
          '        - { type: object, title: ByUrl, required: [url], properties: { url: { type: string }, html: { type: string } }, not: { type: object, required: [html] } }',
          '        - { type: object, title: ByHtml, required: [html], properties: { url: { type: string }, html: { type: string } }, not: { required: [url] } }',
          '    Origin:',
          '      allOf:',
          '        - { type: object, properties: { name: { type: string } } }',
          '        - { type: object, properties: { integration: { type: object, additionalProperties: true } }, not: { required: [integration, name] } }',
        ],
      ),
      buildConfig(),
    );
    const page = findParameterType(build, 'page');

    expect(
      page?.kind === TypeReferenceKind.union
        ? page.variants.map(({ type }) =>
            type.kind === TypeReferenceKind.object ? type.objectConstraints?.forbiddenSets : null,
          )
        : [],
    ).toEqual([[['html']], [['url']]]);
    expect(findParameterType(build, 'origin')).toMatchObject({
      objectConstraints: { forbiddenSets: [['integration', 'name']] },
    });
  });

  it('reads not: {anyOf: [<forbidden sets>]} as one forbidden set per alternative', async () => {
    const build = await buildInlineSdkModel(
      buildSpec(
        "{ type: object, properties: { caching: { $ref: '#/components/schemas/Caching' } } }",
        [
          '    Caching:',
          '      type: object',
          '      required: [disabled]',
          '      properties:',
          '        disabled: { enum: [true] }',
          '        max_age: { type: integer, nullable: true }',
          '        stale_while_revalidate: { type: integer, nullable: true }',
          '      not:',
          '        anyOf:',
          '          - { type: object, required: [max_age], properties: { max_age: { type: integer } } }',
          '          - { type: object, required: [stale_while_revalidate], properties: { stale_while_revalidate: { type: integer } } }',
        ],
      ),
      buildConfig(),
    );

    expect(findParameterType(build, 'caching')).toMatchObject({
      objectConstraints: { forbiddenSets: [['max_age'], ['stale_while_revalidate']] },
    });
  });
});
