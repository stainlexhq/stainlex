import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
} from '@stainlex/diagnostics';
import {
  createOpenapiModule,
  type ISpecDocument,
  NodeRemoteDocumentFetcher,
} from '@stainlex/openapi';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { PrimitiveKind } from '../enums/primitive-kind.enum.js';
import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { ISchemaContext } from '../interfaces/i-schema-context.js';
import { createTypeReferenceService, defaultCasing } from './type-reference.spec-support.js';

const fixtureRoot = fileURLToPath(new URL('../../../../test/fixtures/', import.meta.url));
const openapiModule = createOpenapiModule(
  createSourcePositionsModule().yamlSourceService,
  new NodeRemoteDocumentFetcher(null),
);
const typeReferenceService = createTypeReferenceService(openapiModule);
const unknownType = {
  kind: TypeReferenceKind.primitive,
  primitive: PrimitiveKind.unknown,
  format: null,
  constraints: null,
  isNullable: false,
  isRecursionCut: false,
};
const stringType = {
  kind: TypeReferenceKind.primitive,
  primitive: PrimitiveKind.string,
  format: null,
  constraints: null,
  isNullable: false,
  isRecursionCut: false,
};

/** A property's carried extensions when its schema sets none. */
const carriedNone = {
  paginationPurpose: null,
  deprecation: null,
  excludedTargets: [],
  example: null,
  terraform: null,
  defaultValue: null,
  cliDataAliases: [],
  isReadOnly: false,
  isWriteOnly: false,
};

/**
 * Loads a spec fixture into a schema context with the given declared models.
 *
 * @param relativePath - a file under `test/fixtures/`.
 * @param modelNamesByReference - the declared models, by canonical reference.
 * @returns the context, with an empty collector of its own.
 */
async function loadContext(
  relativePath: string,
  modelNamesByReference: ReadonlyMap<string, string> = new Map(),
): Promise<ISchemaContext> {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const spec: ISpecDocument | null = await openapiModule.specLoaderService.load(
    {
      specPaths: [join(fixtureRoot, relativePath)],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    collector,
  );
  if (spec === null) {
    throw new Error(`${relativePath} did not load`);
  }
  return {
    spec,
    collector,
    reportedSchemaFindings: new Set(),
    modelNamesByReference,
    modelNamesByDuplicatePointer: new Map(),
    propertyOnlyNullableReferences: new Set<string>(),
    isVariantTitleFirst: false,
    namingOverrideCarriers: new Map(),
    sharedTypes: null,
    ownModelPointer: null,
    direction: null,
    isMultipartBody: false,
    casing: defaultCasing,
    reservedTypeNames: [],
    generatedTargets: ['typescript'],
  };
}

describe('TypeReferenceService', () => {
  it('a reference to a declared model is a model reference, not an expansion', async () => {
    const context = await loadContext(
      'acme/m0/openapi.yml',
      new Map([['#/components/schemas/Account', 'Account']]),
    );

    expect(
      typeReferenceService.buildTypeReference(
        { $ref: '#/components/schemas/Account' },
        context,
        [],
      ),
    ).toEqual({
      kind: TypeReferenceKind.model,
      name: 'Account',
      isNullable: false,
      isEmptyObject: false,
    });
  });

  it('an undeclared reference expands inline, keeping nullability and required', async () => {
    const context = await loadContext('acme/m0/openapi.yml');

    expect(
      typeReferenceService.buildTypeReference(
        { $ref: '#/components/schemas/Account' },
        context,
        [],
      ),
    ).toEqual({
      kind: TypeReferenceKind.object,
      isNullable: false,
      nestedName: null,
      additionalProperties: null,
      isClosed: false,
      composedModels: [],
      unmergedTypes: [],
      objectConstraints: null,
      description: null,
      isEmptyObject: false,
      properties: [
        {
          wireName: 'id',
          specPointer: '/components/schemas/Account/properties/id',
          type: stringType,
          isRequired: true,
          description: null,
          ...carriedNone,
        },
        {
          wireName: 'name',
          specPointer: '/components/schemas/Account/properties/name',
          type: stringType,
          isRequired: true,
          description: null,
          ...carriedNone,
        },
        {
          wireName: 'nickname',
          specPointer: '/components/schemas/Account/properties/nickname',
          type: { ...stringType, isNullable: true },
          isRequired: true,
          description: null,
          ...carriedNone,
        },
      ],
      namingOverrides: [],
      hasArraySuffix: false,
    });
  });

  it("an inline object carries its own schema's description, and an undeclared reference the referenced schema's (task 432)", async () => {
    const context = await loadContext('acme/m0/openapi.yml');
    const inline = typeReferenceService.buildTypeReference(
      {
        type: 'object',
        description: 'Where the vehicle is.',
        properties: { lat: { type: 'number' } },
      },
      context,
      [],
    );
    const referenced = typeReferenceService.buildTypeReference(
      { $ref: '#/components/schemas/Address' },
      await loadContext('sdk-model/normalizer/openapi.yml'),
      [],
    );

    expect(inline.kind === TypeReferenceKind.object ? inline.description : 'not an object').toBe(
      'Where the vehicle is.',
    );
    expect(
      referenced.kind === TypeReferenceKind.object ? referenced.description : 'not an object',
    ).toBe('A postal address.');
  });

  it('an array of integers is an array reference', async () => {
    const context = await loadContext('acme/m0/openapi.yml');

    expect(
      typeReferenceService.buildTypeReference(
        { type: 'array', items: { type: 'integer' } },
        context,
        [],
      ),
    ).toEqual({
      kind: TypeReferenceKind.array,
      isNullable: false,
      minItems: null,
      maxItems: null,
      items: { ...stringType, primitive: PrimitiveKind.integer },
      namingOverrides: [],
    });
  });

  it('a dangling reference raises OAS/ReferenceNotFound and becomes unknown', async () => {
    const context = await loadContext('openapi/dangling-reference.yaml');

    expect(
      typeReferenceService.buildTypeReference({ $ref: '#/components/schemas/Nope' }, context, []),
    ).toEqual(unknownType);
    expect(context.collector.list().map((diagnostic) => diagnostic.code)).toEqual([
      'OAS/ReferenceNotFound',
    ]);
  });

  it('an undeclared self-referencing schema stops at the cycle and raises Schema/RecursiveMustBeModel', async () => {
    const context = await loadContext('openapi/self-referencing.yaml');

    expect(
      typeReferenceService.buildTypeReference({ $ref: '#/components/schemas/Node' }, context, []),
    ).toEqual({
      kind: TypeReferenceKind.object,
      isNullable: false,
      nestedName: null,
      additionalProperties: null,
      isClosed: false,
      composedModels: [],
      unmergedTypes: [],
      objectConstraints: null,
      description: null,
      isEmptyObject: false,
      properties: [
        {
          wireName: 'next',
          specPointer: '/components/schemas/Node/properties/next',
          type: { ...unknownType, isRecursionCut: true },
          isRequired: false,
          description: null,
          ...carriedNone,
        },
      ],
      namingOverrides: [],
      hasArraySuffix: false,
    });
    expect(context.collector.list().map(({ code, severity }) => [code, severity])).toEqual([
      ['Schema/RecursiveMustBeModel', DiagnosticSeverity.error],
    ]);
  });

  it('an alias whose schema is a $ref to a declared model resolves to that model', async () => {
    const context = await loadContext(
      'sdk-model/reference-chain.yaml',
      new Map([['#/components/schemas/Account', 'Account']]),
    );

    expect(
      typeReferenceService.buildTypeReference(
        { $ref: '#/components/schemas/AccountAlias' },
        context,
        [],
      ),
    ).toEqual({
      kind: TypeReferenceKind.model,
      name: 'Account',
      isNullable: false,
      isEmptyObject: false,
    });
    expect(context.collector.list()).toEqual([]);
  });

  it('a dangling second hop raises OAS/ReferenceNotFound and becomes unknown', async () => {
    const context = await loadContext('sdk-model/reference-chain.yaml');

    expect(
      typeReferenceService.buildTypeReference(
        { $ref: '#/components/schemas/BrokenAlias' },
        context,
        [],
      ),
    ).toEqual(unknownType);
    expect(
      context.collector.list().map((diagnostic) => [diagnostic.code, diagnostic.message]),
    ).toEqual([
      [
        'OAS/ReferenceNotFound',
        "The reference '#/components/schemas/Nope' points at nothing, or at the wrong kind of node, in this spec.",
      ],
    ]);
  });

  it('resolveSchema follows a chain of references to the schema at its end', async () => {
    const context = await loadContext('sdk-model/reference-chain.yaml');

    expect(
      typeReferenceService.resolveSchema(
        { $ref: '#/components/schemas/AccountCreateBodyAlias' },
        context,
      )?.required,
    ).toEqual(['name']);
  });

  it('a schema that is its own $ref is Schema/DirectlyReferencesSelf and unknown', async () => {
    const context = await loadContext('sdk-model/shapes/openapi.yml');

    expect(
      typeReferenceService.buildTypeReference(
        { $ref: '#/components/schemas/SelfReference' },
        context,
        [],
      ),
    ).toEqual(unknownType);
    expect(context.collector.list().map(({ code }) => code)).toEqual([
      'Schema/DirectlyReferencesSelf',
    ]);
  });

  it('a bare {} is Schema/ObjectHasNoProperties once per schema; x-stainless-any silences it', async () => {
    const context = await loadContext('sdk-model/shapes/openapi.yml');
    const location = ['components', 'schemas', 'ModelInfo'];

    typeReferenceService.buildTypeReference({ description: 'Anything.' }, context, location);
    typeReferenceService.buildTypeReference({ description: 'Anything.' }, context, location);
    const silenced = typeReferenceService.buildTypeReference(
      { type: 'object', 'x-stainless-any': true },
      context,
      ['components', 'schemas', 'TreeNode'],
    );

    expect(silenced).toEqual(unknownType);
    expect(context.collector.list().map(({ code, severity }) => [code, severity])).toEqual([
      ['Schema/ObjectHasNoProperties', DiagnosticSeverity.note],
    ]);
  });

  it('allOf of a declared model goes to composedModels; a lone allOf entry is that entry', async () => {
    const context = await loadContext(
      'sdk-model/shapes/openapi.yml',
      new Map([['#/components/schemas/ModelCapabilities', 'ModelCapabilities']]),
    );
    const capabilities = { $ref: '#/components/schemas/ModelCapabilities' };

    expect(
      typeReferenceService.buildTypeReference(
        { allOf: [capabilities, { properties: { extra: { type: 'string' } } }] },
        context,
        [],
      ),
    ).toMatchObject({
      kind: TypeReferenceKind.object,
      composedModels: [{ kind: TypeReferenceKind.model, name: 'ModelCapabilities' }],
      properties: [{ wireName: 'extra' }],
    });
    expect(
      typeReferenceService.buildTypeReference(
        { allOf: [capabilities], nullable: true, description: 'Wrapped.' },
        context,
        [],
      ),
    ).toEqual({
      kind: TypeReferenceKind.model,
      name: 'ModelCapabilities',
      isNullable: true,
      isEmptyObject: false,
    });
  });

  it('additionalProperties types the extra properties; true is unknown and false is none', async () => {
    const context = await loadContext('acme/m0/openapi.yml');

    expect(
      typeReferenceService.buildTypeReference(
        { type: 'object', additionalProperties: { type: 'string' } },
        context,
        [],
      ),
    ).toMatchObject({ properties: [], additionalProperties: stringType });
    expect(
      typeReferenceService.buildTypeReference(
        { type: 'object', additionalProperties: true },
        context,
        [],
      ),
    ).toMatchObject({ additionalProperties: unknownType });
    expect(
      typeReferenceService.buildTypeReference(
        { type: 'object', properties: {}, additionalProperties: false },
        context,
        [],
      ),
    ).toMatchObject({ additionalProperties: null });
    expect(
      typeReferenceService.buildTypeReference(
        { type: 'object', additionalProperties: {} },
        context,
        [],
      ),
    ).toMatchObject({ additionalProperties: unknownType });
    expect(context.collector.list()).toEqual([]);
  });

  it('type: string with properties follows type: a string, with Schema/KeywordIgnoredForType (T18)', async () => {
    const context = await loadContext('sdk-model/shapes/openapi.yml');

    const type = typeReferenceService.buildTypeReference(
      { type: 'string', properties: { email: { type: 'string' } } },
      context,
      ['components', 'schemas', 'ModelInfo'],
    );

    expect(type).toEqual(stringType);
    expect(
      context.collector.list().map(({ code, severity, message }) => [code, severity, message]),
    ).toEqual([
      [
        'Schema/KeywordIgnoredForType',
        DiagnosticSeverity.warning,
        "`properties` is ignored because the schema's type is `string`.",
      ],
    ]);
  });

  it('raises one Schema/KeywordIgnoredForType per ignored keyword (T18, I1)', async () => {
    const context = await loadContext('sdk-model/shapes/openapi.yml');

    typeReferenceService.buildTypeReference(
      { type: 'string', properties: { email: { type: 'string' } }, additionalProperties: false },
      context,
      ['components', 'schemas', 'ModelInfo'],
    );

    expect(context.collector.list().map(({ code, message }) => [code, message])).toEqual(
      expect.arrayContaining([
        [
          'Schema/KeywordIgnoredForType',
          "`properties` is ignored because the schema's type is `string`.",
        ],
        [
          'Schema/KeywordIgnoredForType',
          "`additionalProperties` is ignored because the schema's type is `string`.",
        ],
      ]),
    );
    expect(context.collector.list()).toHaveLength(2);
  });

  it('a 3.0 exclusiveMinimum: true makes minimum exclusive', async () => {
    const context = await loadContext('acme/m0/openapi.yml');

    expect(
      typeReferenceService.buildTypeReference(
        { type: 'number', minimum: 0, exclusiveMinimum: true },
        context,
        [],
      ),
    ).toMatchObject({ constraints: { minimum: 0, isMinimumExclusive: true, maximum: null } });
  });

  it('an allOf entry that is a union is kept as an unmerged type, never merged away', async () => {
    const context = await loadContext('sdk-model/shapes/openapi.yml');

    expect(
      typeReferenceService.buildTypeReference(
        {
          allOf: [
            { type: 'object', properties: { id: { type: 'string' } } },
            {
              oneOf: [
                { $ref: '#/components/schemas/CardPayment' },
                { $ref: '#/components/schemas/BankPayment' },
              ],
            },
          ],
        },
        context,
        [],
      ),
    ).toMatchObject({
      kind: TypeReferenceKind.object,
      properties: [{ wireName: 'id' }],
      unmergedTypes: [{ kind: TypeReferenceKind.union }],
    });
  });

  it('properties beside a oneOf are an object that keeps the union as an unmerged type', async () => {
    const context = await loadContext('sdk-model/shapes/openapi.yml');

    expect(
      typeReferenceService.buildTypeReference(
        {
          properties: { amount: { type: 'integer' } },
          oneOf: [
            { $ref: '#/components/schemas/CardPayment' },
            { $ref: '#/components/schemas/BankPayment' },
          ],
        },
        context,
        [],
      ),
    ).toMatchObject({
      kind: TypeReferenceKind.object,
      properties: [{ wireName: 'amount' }],
      unmergedTypes: [{ kind: TypeReferenceKind.union }],
    });
  });

  it('an allOf fragment adds only its required, raising nothing', async () => {
    const context = await loadContext('acme/m0/openapi.yml');

    expect(
      typeReferenceService.buildTypeReference(
        {
          allOf: [
            { type: 'object', properties: { id: { type: 'string' } } },
            { required: ['id'], description: 'Requires id.' },
          ],
        },
        context,
        [],
      ),
    ).toMatchObject({ properties: [{ wireName: 'id', isRequired: true }], unmergedTypes: [] });
    expect(context.collector.list()).toEqual([]);
  });
});
