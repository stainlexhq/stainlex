import {
  type IModelDefinition,
  type IObjectConstraintsModel,
  type IObjectTypeReference,
  type IPrimitiveTypeReference,
  type IPropertyModel,
  type IValueConstraintsModel,
  PrimitiveKind,
  type TypeReference,
  TypeReferenceKind,
  ModelWireUse,
} from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';
import {
  type ITestValueEntry,
  type ITestValueMatchScope,
  PatternCharacterService,
  PatternValueService,
  ScalarMatchService,
  type TestValue,
  TestValueKind,
  TestValueMatchService,
} from '@stainlex/writer-kit';

import { TypePosition } from '../enums/type-position.enum.js';
import {
  readTypes,
  testTypePositionService as typePositionService,
} from './test-value.spec-support.js';

const service = new TestValueMatchService(
  new ScalarMatchService(new PatternValueService(new PatternCharacterService())),
);
const scope: ITestValueMatchScope = {
  typeReader: readTypes(typePositionService.buildScope(TypePosition.request, [])),
  enteredModels: [],
  isOneOfExclusive: false,
  isExcessPropertyRefused: false,
  isFormatExact: false,
  isCoerced: false,
};

/** A scalar value. */
const scalar = (value: string | number | boolean | null): TestValue => ({
  kind: TestValueKind.scalar,
  value,
});

/** An object value of the keys given, each a string of its own name. */
const objectValue = (...wireNames: string[]): TestValue => ({
  kind: TestValueKind.object,
  entries: wireNames.map((wireName): ITestValueEntry => ({
    wireName,
    value: scalar(wireName),
    isOptional: false,
  })),
});

/** A primitive of the kind, format and constraints given. */
const primitive = (
  kind: PrimitiveKind,
  format: string | null = null,
  constraints: Partial<IValueConstraintsModel> = {},
): IPrimitiveTypeReference => ({
  kind: TypeReferenceKind.primitive,
  primitive: kind,
  format,
  constraints: {
    minimum: null,
    maximum: null,
    isMinimumExclusive: false,
    isMaximumExclusive: false,
    minLength: null,
    maxLength: null,
    pattern: null,
    ...constraints,
  },
  isNullable: false,
  isRecursionCut: false,
});

/** A property of the type given. */
const property = (wireName: string, isRequired: boolean, isReadOnly = false): IPropertyModel => ({
  wireName,
  specPointer: '',
  type: primitive(PrimitiveKind.string),
  isRequired,
  isReadOnly,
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

/** An object of the properties, extra-properties type and keywords given. */
const objectOf = (
  properties: readonly IPropertyModel[],
  additionalProperties: TypeReference | null = null,
  objectConstraints: IObjectConstraintsModel | null = null,
): IObjectTypeReference => ({
  kind: TypeReferenceKind.object,
  properties,
  additionalProperties,
  composedModels: [],
  unmergedTypes: [],
  objectConstraints,
  isClosed: false,
  isNullable: false,
  description: null,
  isEmptyObject: false,
  nestedName: null,
  namingOverrides: [],
  hasArraySuffix: false,
});

/** Object keywords, none stated but those given. */
const keywords = (stated: Partial<IObjectConstraintsModel>): IObjectConstraintsModel => ({
  minProperties: null,
  maxProperties: null,
  undeclaredRequired: [],
  requiredAlternatives: [],
  forbiddenSets: [],
  composedRequired: [],
  ...stated,
});

const text = primitive(PrimitiveKind.string);

describe('TestValueMatchService (T8b)', () => {
  it('refuses a value of another JSON type, and accepts anything for unknown', () => {
    expect(service.matches(scalar(0), text, scope)).toBe(false);
    expect(service.matches(objectValue(), text, scope)).toBe(false);
    expect(service.matches(scalar('a'), primitive(PrimitiveKind.integer), scope)).toBe(false);
    expect(service.matches(scalar(0.5), primitive(PrimitiveKind.integer), scope)).toBe(false);
    expect(service.matches(objectValue('a'), primitive(PrimitiveKind.unknown), scope)).toBe(true);
  });

  it('judges a parameter as text coerced to each type, as Prism does for path, query and header (D3 I2)', () => {
    const coerced: ITestValueMatchScope = { ...scope, isCoerced: true };

    expect([
      service.matches(scalar(0), text, coerced),
      service.matches(scalar('12'), primitive(PrimitiveKind.integer), coerced),
      service.matches(scalar('true'), primitive(PrimitiveKind.boolean), coerced),
      service.matches(scalar('id'), primitive(PrimitiveKind.integer), coerced),
    ]).toEqual([true, true, true, false]);
  });

  it('accepts null only where the type allows it', () => {
    expect(service.matches(scalar(null), text, scope)).toBe(false);
    expect(service.matches(scalar(null), { ...text, isNullable: true }, scope)).toBe(true);
  });

  it('checks an enum’s members and a constant’s value', () => {
    const target: TypeReference = {
      kind: TypeReferenceKind.enum,
      primitive: PrimitiveKind.string,
      members: [{ value: 'ip', name: null, description: null, deprecation: null }],
      isNullable: false,
      isNominal: false,
      namingOverrides: [],
    };
    const constant: TypeReference = {
      kind: TypeReferenceKind.constant,
      value: 'ip6',
      isNullable: false,
      isNominal: false,
      isAutoFilled: false,
    };

    expect([
      service.matches(scalar('ip'), target, scope),
      service.matches(scalar('ip6'), target, scope),
      service.matches(scalar('ip6'), constant, scope),
    ]).toEqual([true, false, true]);
  });

  it('checks a string’s lengths by code point and its pattern, and accepts a pattern that does not compile', () => {
    expect(
      service.matches(
        scalar('a'.repeat(33)),
        primitive(PrimitiveKind.string, null, { maxLength: 32 }),
        scope,
      ),
    ).toBe(false);
    expect(
      service.matches(scalar('😀'), primitive(PrimitiveKind.string, null, { maxLength: 1 }), scope),
    ).toBe(true);
    expect(
      service.matches(
        scalar('a b'),
        primitive(PrimitiveKind.string, null, { pattern: '^[a-z]+$' }),
        scope,
      ),
    ).toBe(false);
    expect(
      service.matches(
        scalar('a b'),
        primitive(PrimitiveKind.string, null, { pattern: '(' }),
        scope,
      ),
    ).toBe(true);
  });

  it('refuses a string without its format’s shape, and accepts any string for a format of no known shape', () => {
    expect(
      service.matches(scalar('example.com'), primitive(PrimitiveKind.string, 'ipv4'), scope),
    ).toBe(false);
    expect(
      service.matches(scalar('192.0.2.1'), primitive(PrimitiveKind.string, 'ipv4'), scope),
    ).toBe(true);
    expect(
      service.matches(scalar('app_id'), primitive(PrimitiveKind.string, 'hostname'), scope),
    ).toBe(false);
    expect(
      service.matches(scalar('anything'), primitive(PrimitiveKind.string, 'binary'), scope),
    ).toBe(true);
  });

  it('checks a number’s inclusive and exclusive bounds', () => {
    const bounded = primitive(PrimitiveKind.number, null, {
      minimum: 0,
      isMinimumExclusive: true,
      maximum: 5,
    });

    expect([0, 1, 5, 6].map((value) => service.matches(scalar(value), bounded, scope))).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });

  it('checks a list’s item count and items', () => {
    const list: TypeReference = {
      kind: TypeReferenceKind.array,
      items: text,
      minItems: 1,
      maxItems: null,
      isNullable: false,
      namingOverrides: [],
    };

    expect(service.matches({ kind: TestValueKind.list, items: [] }, list, scope)).toBe(false);
    expect(service.matches({ kind: TestValueKind.list, items: [scalar(0)] }, list, scope)).toBe(
      false,
    );
    expect(service.matches({ kind: TestValueKind.list, items: [scalar('a')] }, list, scope)).toBe(
      true,
    );
  });

  it('refuses an object that lacks a required property, unless it is readOnly, and checks extra properties against a map', () => {
    expect(service.matches(objectValue(), objectOf([property('id', true)]), scope)).toBe(false);
    expect(service.matches(objectValue(), objectOf([property('id', true, true)]), scope)).toBe(
      true,
    );
    expect(
      service.matches(objectValue('key'), objectOf([], primitive(PrimitiveKind.integer)), scope),
    ).toBe(false);
    expect(service.matches(objectValue('key'), objectOf([]), scope)).toBe(true);
  });

  it('refuses an entry a closed object does not declare (D3 I3)', () => {
    const closed = { ...objectOf([property('name', true)]), isClosed: true };

    expect(service.matches(objectValue('name', 'tag'), closed, scope)).toBe(false);
    expect(service.matches(objectValue('name'), closed, scope)).toBe(true);
  });

  it('checks the object keywords: counts, alternatives one of which a oneOf takes, and forbidden sets', () => {
    const pair = [property('a', false), property('b', false)];

    expect(
      service.matches(objectValue(), objectOf(pair, null, keywords({ minProperties: 1 })), scope),
    ).toBe(false);
    expect(
      service.matches(
        objectValue('a', 'b'),
        objectOf(
          pair,
          null,
          keywords({ requiredAlternatives: [{ alternatives: [['a'], ['b']], isExclusive: true }] }),
        ),
        scope,
      ),
    ).toBe(false);
    expect(
      service.matches(
        objectValue('a', 'b'),
        objectOf(pair, null, keywords({ forbiddenSets: [['a', 'b']] })),
        scope,
      ),
    ).toBe(false);
    expect(
      service.matches(
        objectValue('a'),
        objectOf(pair, null, keywords({ undeclaredRequired: ['c'] })),
        scope,
      ),
    ).toBe(false);
  });

  it('checks a union through any variant, a nested oneOf read as an anyOf', () => {
    const union: TypeReference = {
      kind: TypeReferenceKind.union,
      variants: [text, { ...text }].map((type) => ({
        name: 'Variant',
        type,
        discriminatorValue: null,
        deprecation: null,
        reference: null,
        excludedTargets: [],
        namingOverrides: [],
      })),
      discriminatorProperty: null,
      isExclusive: true,
      isNullable: false,
      namingOverrides: [],
    };

    expect(service.matches(scalar('a'), union, scope)).toBe(true);
    expect(service.matches(scalar(0), union, scope)).toBe(false);
  });

  it('checks a model through its definition, and accepts one it does not find', () => {
    const definition: IModelDefinition = {
      ...objectOf([property('id', true)]),
      name: 'Thing',
      nameBeforeClassRename: null,
      configKeyPath: null,
      isReachedByMethod: true,
      isReachedByForcedModel: false,
      specPointer: null,
      resourcePath: [],
      isStandaloneApi: false,
      nonObjectType: null,
      description: null,
      aliasOf: null,
      deprecation: null,
      paramsModelName: null,
      excludedTargets: [],
      isForced: false,
      isParamsForced: false,
      keepsGoParamsName: false,
      namingOverrides: [],
      wireUse: ModelWireUse.response,
    };
    const thingScope: ITestValueMatchScope = {
      ...scope,
      typeReader: readTypes(typePositionService.buildScope(TypePosition.request, [definition])),
    };
    const reference = (name: string): TypeReference => ({
      kind: TypeReferenceKind.model,
      name,
      isNullable: false,
      isEmptyObject: false,
    });

    expect(service.matches(objectValue(), reference('Thing'), thingScope)).toBe(false);
    expect(service.matches(objectValue('id'), reference('Thing'), thingScope)).toBe(true);
    expect(service.matches(objectValue(), reference('Missing'), thingScope)).toBe(true);
  });

  describe('toValidExample (M2c task 123)', () => {
    const bucket = primitive(PrimitiveKind.string, null, { maxLength: 20 });
    const oneOf = (...variants: TypeReference[]): TypeReference => ({
      kind: TypeReferenceKind.union,
      variants: variants.map((type, index) => ({
        type,
        name: `Variant${index}`,
        discriminatorValue: null,
        reference: null,
        deprecation: null,
        excludedTargets: [],
        namingOverrides: [],
      })),
      isExclusive: true,
      discriminatorProperty: null,
      isNullable: false,
      namingOverrides: [],
    });

    it('takes an example the type accepts, as a test value', () => {
      expect(service.toValidExample('my-data-bucket', bucket, scope)).toEqual(
        scalar('my-data-bucket'),
      );
    });

    it('refuses an example outside the length its type allows, and an absent one', () => {
      expect(service.toValidExample('x'.repeat(21), bucket, scope)).toBeNull();
      expect(service.toValidExample(null, bucket, scope)).toBeNull();
    });

    it('takes an object example in key order', () => {
      expect(
        service.toValidExample(
          { b: 'b', a: 'a' },
          objectOf([property('a', true), property('b', true)]),
          scope,
        ),
      ).toEqual(objectValue('b', 'a'));
    });

    it('refuses an example that matches two variants of a oneOf, and takes one that matches one', () => {
      const startsWithA = primitive(PrimitiveKind.string, null, { pattern: '^a' });
      const endsWithB = primitive(PrimitiveKind.string, null, { pattern: 'b$' });
      const union = oneOf(startsWithA, endsWithB);

      expect(service.toValidExample('ab', union, scope)).toBeNull();
      expect(service.toValidExample('ac', union, scope)).toEqual(scalar('ac'));
    });

    it('refuses a coerced parameter example whose own JSON kind is not its type, which the mock alone would accept (task 138)', () => {
      const coerced: ITestValueMatchScope = { ...scope, isCoerced: true };

      expect(
        service.toValidExample(1689520412000, primitive(PrimitiveKind.string), coerced),
      ).toBeNull();
      expect(service.toValidExample(true, primitive(PrimitiveKind.string), coerced)).toBeNull();
      expect(service.toValidExample('true', primitive(PrimitiveKind.boolean), coerced)).toBeNull();
      expect(service.toValidExample('2', primitive(PrimitiveKind.string), coerced)).toEqual(
        scalar('2'),
      );
    });

    it('refuses an object example holding a readOnly key in a request or a key an indexless object does not declare, as derived values are not (task 138)', () => {
      const group = objectOf([property('id', true), property('name', false, true)]);
      const map = objectOf([], primitive(PrimitiveKind.string));

      expect(service.toValidExample({ id: 'id', name: 'name' }, group, scope)).toBeNull();
      expect(service.toValidExample({ id: 'id', other: 'other' }, group, scope)).toBeNull();
      expect(service.toValidExample({ id: 'id' }, group, scope)).toEqual(objectValue('id'));
      expect(service.toValidExample({ env: 'env' }, map, scope)).toEqual(objectValue('env'));
      expect(service.matches(objectValue('id', 'name', 'other'), group, scope)).toBe(true);
    });
  });
});
