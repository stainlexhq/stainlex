import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import {
  createSdkModelModule,
  type IObjectTypeReference,
  type IPrimitiveTypeReference,
  type IPropertyModel,
  type ISdkModel,
  type IUnionTypeReference,
  PrimitiveKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { type ITestValueContext, type IUnwritableShape, TestValueKind } from '@stainlex/writer-kit';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  buildRequestContext,
  testValueDeriverService,
  testValueParts,
  testValueService,
} from './test-value.spec-support.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/sdk-model/test-values/', import.meta.url),
);

/** Builds the SDK model of the test-values fixture; these tests use none of its models. */
async function buildModel(): Promise<ISdkModel> {
  const { yamlSourceService } = createSourcePositionsModule();
  const configModule = createConfigModule(yamlSourceService);
  const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
  const { sdkModelBuilderService } = createSdkModelModule(openapiModule, configModule);
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(
    join(fixtureDirectory, 'stainless.yml'),
    collector,
  );
  const config = configModule.configValidationService.validate(configDocument, collector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [join(fixtureDirectory, 'openapi.yml')],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    collector,
  );
  if (config === null || spec === null) {
    throw new Error('the test-values fixture did not load');
  }
  return sdkModelBuilderService.build(
    {
      spec,
      configDocument,
      config,
      editions: configModule.editionService.resolve(config, collector, configDocument.positions),
      extensionScanTargets: { enabledTargets: [], generatedTargets: [] },
      reservedTypeNames: [],
    },
    collector,
  );
}

/** A string with the lengths and pattern given. */
const text = (
  maxLength: number | null = null,
  pattern: string | null = null,
): IPrimitiveTypeReference => ({
  kind: TypeReferenceKind.primitive,
  primitive: PrimitiveKind.string,
  format: null,
  constraints: {
    minimum: null,
    maximum: null,
    isMinimumExclusive: false,
    isMaximumExclusive: false,
    minLength: null,
    maxLength,
    pattern,
  },
  isNullable: false,
  isRecursionCut: false,
});

/** A property of the type given. */
const property = (wireName: string, type: TypeReference, isRequired: boolean): IPropertyModel => ({
  wireName,
  specPointer: '',
  type,
  isRequired,
  isReadOnly: false,
  isWriteOnly: false,
  example: null,
  description: null,
  paginationPurpose: null,
  deprecation: null,
  excludedTargets: [],
  terraform: null,
  defaultValue: null,
  cliDataAliases: [],
});

/** An object of the properties given, a map of `additionalProperties` when there are none. */
const objectOf = (
  properties: readonly IPropertyModel[],
  additionalProperties: TypeReference | null = null,
  unmergedTypes: readonly TypeReference[] = [],
): IObjectTypeReference => ({
  kind: TypeReferenceKind.object,
  properties,
  additionalProperties,
  composedModels: [],
  unmergedTypes,
  objectConstraints: null,
  isClosed: false,
  isNullable: false,
  description: null,
  isEmptyObject: false,
  nestedName: null,
  namingOverrides: [],
  hasArraySuffix: false,
});

/** A union of the types given, a `oneOf` when exclusive, its variants named `V0`, `V1`, … */
const unionOf = (isExclusive: boolean, ...types: TypeReference[]): IUnionTypeReference => ({
  kind: TypeReferenceKind.union,
  variants: types.map((type, index) => ({
    name: `V${String(index)}`,
    type,
    discriminatorValue: null,
    deprecation: null,
    reference: null,
    excludedTargets: [],
    namingOverrides: [],
  })),
  discriminatorProperty: null,
  isExclusive,
  isNullable: false,
  namingOverrides: [],
});

/** A one-member string enum. */
const only = (value: string): TypeReference => ({
  kind: TypeReferenceKind.enum,
  primitive: PrimitiveKind.string,
  members: [{ value, name: null, description: null, deprecation: null }],
  isNullable: false,
  isNominal: false,
  namingOverrides: [],
});

const integer: TypeReference = {
  kind: TypeReferenceKind.primitive,
  primitive: PrimitiveKind.integer,
  format: null,
  constraints: null,
  isNullable: false,
  isRecursionCut: false,
};

/** A string no value can be derived for: its pattern holds a lookahead. */
const refusedText: IPrimitiveTypeReference = {
  kind: TypeReferenceKind.primitive,
  primitive: PrimitiveKind.string,
  format: null,
  constraints: {
    minimum: null,
    maximum: null,
    isMinimumExclusive: false,
    isMaximumExclusive: false,
    minLength: null,
    maxLength: null,
    pattern: '^(?=a)b$',
  },
  isNullable: false,
  isRecursionCut: false,
};

/** An object whose one required property, `child`, is of the type given. */
const holding = (child: TypeReference): IObjectTypeReference => ({
  kind: TypeReferenceKind.object,
  properties: [
    {
      wireName: 'child',
      specPointer: '',
      type: child,
      isRequired: true,
      isReadOnly: false,
      isWriteOnly: false,
      example: null,
      description: null,
      paginationPurpose: null,
      deprecation: null,
      excludedTargets: [],
      terraform: null,
      defaultValue: null,
      cliDataAliases: [],
    },
  ],
  additionalProperties: null,
  isClosed: false,
  composedModels: [],
  unmergedTypes: [],
  objectConstraints: null,
  isNullable: false,
  description: null,
  isEmptyObject: false,
  nestedName: null,
  namingOverrides: [],
  hasArraySuffix: false,
});

/**
 * A union nested `depth` deep whose every variant refuses: a string no value matches, and an object
 * holding the next union down, which ends in that string.
 */
const nestRefusingUnions = (depth: number, isExclusive: boolean): TypeReference =>
  depth === 0
    ? refusedText
    : ({
        kind: TypeReferenceKind.union,
        variants: [refusedText, holding(nestRefusingUnions(depth - 1, isExclusive))].map(
          (type) => ({
            name: 'Variant',
            type,
            discriminatorValue: null,
            deprecation: null,
            reference: null,
            excludedTargets: [],
            namingOverrides: [],
          }),
        ),
        discriminatorProperty: null,
        isExclusive,
        isNullable: false,
        namingOverrides: [],
      } satisfies IUnionTypeReference);

/**
 * An object nested `depth` deep, each level composing a union of two object variants that both
 * refuse: one holding the next level down, which ends in a string no value matches, and one whose
 * required property is that string (the union an object merges in, T7).
 */
const nestRefusingObjectUnions = (depth: number, isExclusive: boolean): TypeReference =>
  depth === 0
    ? refusedText
    : objectOf([], null, [
        unionOf(
          isExclusive,
          objectOf([property('child', nestRefusingObjectUnions(depth - 1, isExclusive), true)]),
          objectOf([property('bad', refusedText, true)]),
        ),
      ]);

describe('the cost of choosing a union variant (m6)', () => {
  let model: ISdkModel;

  beforeAll(async () => {
    model = await buildModel();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([false, true])(
    'derives each variant once per level, so unions that all refuse cost linearly in their depth (exclusive: %s)',
    (isExclusive) => {
      const depth = 10;
      const shapes: IUnwritableShape[] = [];
      const context: ITestValueContext = {
        ...buildRequestContext(model, false),
        findings: { shapes, subject: 'method things.create', specPointer: null },
      };
      const refusals = vi.spyOn(testValueParts.testValueFindingService, 'recordValueRefusal');

      testValueService.renderValue(nestRefusingUnions(depth, isExclusive), 'value', context);

      expect(refusals).toHaveBeenCalledTimes(depth + 1);
    },
  );

  it.each([false, true])(
    'derives each variant an object merges in once per level, so the cost is linear there too (exclusive: %s)',
    (isExclusive) => {
      const depth = 10;
      const context: ITestValueContext = {
        ...buildRequestContext(model, false),
        findings: { shapes: [], subject: 'method things.create', specPointer: null },
      };
      const refusals = vi.spyOn(testValueParts.testValueFindingService, 'recordValueRefusal');

      testValueService.renderValue(nestRefusingObjectUnions(depth, isExclusive), 'value', context);

      expect(refusals).toHaveBeenCalledTimes(depth + 1);
    },
  );
});

describe('a oneOf test value matches one variant alone (T8b)', () => {
  let model: ISdkModel;
  const render = (type: TypeReference, name: string, includesOptional = false): string | null =>
    testValueService.renderValue(type, name, buildRequestContext(model, includesOptional));

  beforeAll(async () => {
    model = await buildModel();
  });

  it('keeps a value that already matches one variant alone', () => {
    expect(render(unionOf(true, text(), integer), 'name')).toBe("'name'");
  });

  it('pads a string to one past another variant’s maxLength, within its own (app_id)', () => {
    const appId = unionOf(true, text(32), text(36));

    expect(render(appId, 'app_id')).toBe(`'${'app_id'.padEnd(33, 'x')}'`);
    expect(render({ ...appId, isExclusive: false }, 'app_id')).toBe("'app_id'");
  });

  it('appends a character another variant’s pattern refuses, a dot first (d1 database_id, m1)', () => {
    const databaseId = unionOf(true, text(), text(null, '^[a-zA-Z0-9][a-zA-Z0-9_-]*$'));

    expect(render(databaseId, 'database_id')).toBe("'database_id.'");
  });

  it('leaves out the optional entries that let another variant match too (dlp)', () => {
    const entries = unionOf(
      true,
      objectOf([property('name', text(), true), property('entry_id', text(), false)]),
      objectOf([property('entry_id', text(), true)]),
    );

    expect(render(entries, 'entry', true)).toBe("{ name: 'name' }");
  });

  it('adds an optional enum property only its variant allows (configuration)', () => {
    const configuration = unionOf(
      true,
      objectOf([property('target', only('ip'), false), property('value', text(), false)]),
      objectOf([property('target', only('ip6'), false), property('value', text(), false)]),
    );

    expect(render(configuration, 'configuration')).toBe("{ target: 'ip' }");
  });

  it('gives a map one entry whose value fits its variant alone (resources)', () => {
    const resources = unionOf(true, objectOf([], text()), objectOf([], integer));

    expect(render(resources, 'resources')).toBe("{ key: 'key' }");
  });

  it('chooses the variant merged into an object as a union value is chosen (T7)', () => {
    const body = objectOf([], null, [
      unionOf(
        true,
        objectOf([property('target', only('ip'), false)]),
        objectOf([property('target', only('ip6'), false)]),
      ),
    ]);

    expect(render(body, 'configuration')).toBe("{ target: 'ip' }");
  });

  it('keeps a value a closed variant refuses, which an open one would also match (D3 I3)', () => {
    const named = [property('name', text(), true)];
    const union = unionOf(true, objectOf([...named, property('tag', text(), true)]), {
      ...objectOf(named),
      isClosed: true,
    });

    expect(render(union, 'value')).toBe("{ name: 'name', tag: 'tag' }");
    expect(
      render(
        {
          ...union,
          variants: union.variants.map((variant) => ({
            ...variant,
            type: { ...variant.type, isClosed: false },
          })),
        },
        'value',
      ),
    ).toBe("{ name: 'name' }");
  });

  it('judges a parameter as the text the mock coerces it from, so 0 matches a string too (D3 I2)', () => {
    const id = unionOf(true, integer, text(36));
    const parameterContext: ITestValueContext = {
      ...buildRequestContext(model, false),
      isCoerced: true,
    };

    expect(testValueService.renderValue(id, 'id', parameterContext)).toBe("'id'");
    expect(render(id, 'id')).toBe('0');
  });

  it('marks a value no candidate makes exclusive, writes nothing for it and refuses nothing (U1, D4)', () => {
    const shapes: IUnwritableShape[] = [];
    const context: ITestValueContext = {
      ...buildRequestContext(model, false),
      findings: { shapes, subject: 'method things.create', specPointer: '/paths/~1things' },
    };
    const subnet = unionOf(true, text(), text());

    expect(testValueDeriverService.deriveValue(subnet, 'subnet', context)).toEqual({
      kind: TestValueKind.ambiguous,
      value: { kind: TestValueKind.scalar, value: 'subnet' },
      name: 'subnet',
      variantNames: ['V0', 'V1'],
      subject: 'method things.create',
      specPointer: '/paths/~1things',
    });
    expect(testValueService.renderValue(subnet, 'subnet', context)).toBeNull();
    expect(shapes).toEqual([]);
  });
});
