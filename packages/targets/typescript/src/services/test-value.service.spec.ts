import {
  type IArrayTypeReference,
  type IConstantTypeReference,
  type IEnumTypeReference,
  type IModelDefinition,
  type IModelTypeReference,
  type IObjectTypeReference,
  type IPrimitiveTypeReference,
  type IPropertyModel,
  type IUnionTypeReference,
  type IUnionVariantModel,
  type IValueConstraintsModel,
  PrimitiveKind,
  type TypeReference,
  TypeReferenceKind,
  noValueConstraints,
} from '@stainlex/sdk-model';
import {
  type ITestOmittedValue,
  type ITestValueContext,
  type ITestValueFindings,
  type IUnwritableShape,
  TestValueKind,
  UnwritableShapeKind,
} from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { TypePosition } from '../enums/type-position.enum.js';
import {
  carriedNone,
  readTypes,
  testTypePositionService as typePositionService,
  testValueService as service,
  text,
  unionVariant,
} from './test-value.spec-support.js';
import { buildContext } from '../../test/acme-test-value-context.js';

const roleEnum: IEnumTypeReference = {
  kind: TypeReferenceKind.enum,
  primitive: PrimitiveKind.string,
  members: ['user', 'assistant'].map((value) => ({
    value,
    name: null,
    description: null,
    deprecation: null,
  })),
  isNullable: true,
  isNominal: false,
  namingOverrides: [],
};

describe('TestValueService', () => {
  let context: ITestValueContext;

  beforeAll(async () => {
    context = await buildContext();
  });

  it("the test value of a role enum is 'user', its first non-null member, even when nullable", () => {
    expect(service.renderValue(roleEnum, 'role', context)).toBe("'user'");
  });

  it('an enum of numbers gives its first number, and the test value of a constant is its own value', () => {
    const numbers: IEnumTypeReference = {
      ...roleEnum,
      primitive: PrimitiveKind.integer,
      members: [7, 9].map((value) => ({ value, name: null, description: null, deprecation: null })),
    };
    const constant: IConstantTypeReference = {
      kind: TypeReferenceKind.constant,
      value: 'model',
      isNullable: false,
      isNominal: false,
      isAutoFilled: false,
    };

    expect(service.renderValue(numbers, 'level', context)).toBe('7');
    expect(service.renderValue(constant, 'type', context)).toBe("'model'");
  });

  it("a reference to a declared enum model gives the enum's first member, not an object", () => {
    expect(
      service.renderValue(
        {
          kind: TypeReferenceKind.model,
          name: 'CardStatus',
          isNullable: false,
          isEmptyObject: false,
        },
        'status',
        context,
      ),
    ).toBe("'active'");
  });

  it('the union test value is the first variant with its discriminator set', () => {
    const kindEnum: IEnumTypeReference = {
      ...roleEnum,
      isNullable: false,
      members: ['text', 'image'].map((value) => ({
        value,
        name: null,
        description: null,
        deprecation: null,
      })),
    };
    const variant = (name: string, discriminatorValue: string): IUnionVariantModel => ({
      name,
      discriminatorValue,
      reference: null,
      deprecation: null,
      excludedTargets: [],
      type: {
        kind: TypeReferenceKind.object,
        properties: [
          {
            wireName: 'kind',
            type: kindEnum,
            isRequired: false,
            description: null,
            ...carriedNone,
          },
          { wireName: 'body', type: text, isRequired: true, description: null, ...carriedNone },
        ],
        additionalProperties: null,
        isClosed: false,
        composedModels: [],
        unmergedTypes: [],
        objectConstraints: null,
        description: null,
        isEmptyObject: false,
        nestedName: null,
        isNullable: false,
        namingOverrides: [],
        hasArraySuffix: false,
      },
      namingOverrides: [],
    });
    const union: IUnionTypeReference = {
      kind: TypeReferenceKind.union,
      variants: [variant('Image', 'image'), variant('Text', 'text')],
      discriminatorProperty: 'kind',
      isExclusive: false,
      isNullable: false,
      namingOverrides: [],
    };

    expect(service.renderValue(union, 'block', { ...context, includesOptional: false })).toBe(
      "{ kind: 'image', body: 'body' }",
    );
  });

  it('the union test value skips a variant with no value of its own', () => {
    const union: IUnionTypeReference = {
      kind: TypeReferenceKind.union,
      variants: [
        {
          name: 'Self',
          type: {
            kind: TypeReferenceKind.model,
            name: 'Node',
            isNullable: false,
            isEmptyObject: false,
          },
          discriminatorValue: null,
          deprecation: null,
          reference: null,
          excludedTargets: [],
          namingOverrides: [],
        },
        {
          name: 'Text',
          type: text,
          discriminatorValue: null,
          deprecation: null,
          reference: null,
          excludedTargets: [],
          namingOverrides: [],
        },
      ],
      discriminatorProperty: null,
      isExclusive: false,
      isNullable: false,
      namingOverrides: [],
    };

    expect(service.renderValue(union, 'node', { ...context, modelsInProgress: ['Node'] })).toBe(
      "'node'",
    );
    expect(service.renderValue({ ...union, variants: [] }, 'node', context)).toBeNull();
  });

  describe('a composition', () => {
    const property = (wireName: string, isRequired: boolean): IPropertyModel => ({
      wireName,
      type: text,
      isRequired,
      description: null,
      ...carriedNone,
    });
    const base = (): ITestValueContext => {
      const [template] = context.model.models;
      if (template === undefined) {
        throw new Error('the acme M1 fixture declares no model');
      }
      const models = [
        {
          ...template,
          name: 'Base',
          aliasOf: null,
          nonObjectType: null,
          composedModels: [],
          unmergedTypes: [],
          objectConstraints: null,
          properties: [property('name', true), property('nickname', false)],
        },
      ];
      return {
        ...context,
        model: { ...context.model, models },
        typeReader: readTypes(typePositionService.buildScope(TypePosition.request, models)),
      };
    };
    const composedObject = (overrides: Partial<IObjectTypeReference>): IObjectTypeReference => ({
      kind: TypeReferenceKind.object,
      properties: [property('id', true)],
      additionalProperties: null,
      isClosed: false,
      composedModels: [
        { kind: TypeReferenceKind.model, name: 'Base', isNullable: false, isEmptyObject: false },
      ],
      unmergedTypes: [],
      objectConstraints: null,
      description: null,
      isEmptyObject: false,
      nestedName: null,
      isNullable: false,
      namingOverrides: [],
      hasArraySuffix: false,
      ...overrides,
    });

    it("has every part's required fields, and the optional ones only when the test fills them", () => {
      const composed = composedObject({});

      expect(service.renderValue(composed, 'account', { ...base(), includesOptional: false })).toBe(
        "{ name: 'name', id: 'id' }",
      );
      expect(service.renderValue(composed, 'account', { ...base(), includesOptional: true })).toBe(
        "{ name: 'name', nickname: 'nickname', id: 'id' }",
      );
    });

    it('writes a key once when the object and a composed model both declare it', () => {
      const composed = composedObject({ properties: [property('name', true)] });

      expect(service.renderValue(composed, 'account', { ...base(), includesOptional: false })).toBe(
        "{ name: 'name' }",
      );
    });

    it('merges the first object variant of a union no object can merge into its entries (T7)', () => {
      const variant = composedObject({ properties: [property('body', true)], composedModels: [] });
      const union: IUnionTypeReference = {
        kind: TypeReferenceKind.union,
        variants: [
          {
            name: 'Body',
            type: variant,
            discriminatorValue: null,
            deprecation: null,
            reference: null,
            excludedTargets: [],
            namingOverrides: [],
          },
        ],
        discriminatorProperty: null,
        isExclusive: false,
        isNullable: false,
        namingOverrides: [],
      };
      const composed = composedObject({ composedModels: [], unmergedTypes: [union] });

      expect(service.renderValue(composed, 'account', { ...base(), includesOptional: false })).toBe(
        "{ body: 'body', id: 'id' }",
      );
    });

    describe('of scalars only', () => {
      const emptyObjectType = composedObject({
        properties: [],
        composedModels: [],
        isEmptyObject: true,
      });
      const scalarModels = (): ITestValueContext => {
        const { model, ...rest } = base();
        const [template] = model.models;
        if (template === undefined) {
          throw new Error('the acme M1 fixture declares no model');
        }
        const declared = (name: string, nonObjectType: TypeReference | null): IModelDefinition => ({
          ...template,
          name,
          aliasOf: null,
          nonObjectType,
          composedModels: [],
          unmergedTypes: [],
          objectConstraints: null,
          properties: [],
        });
        const models = [
          declared('Uuid', text),
          declared('Kind', roleEnum),
          declared('Empty', emptyObjectType),
          { ...declared('Slug', null), unmergedTypes: [text] },
        ];
        return {
          ...rest,
          model: { ...model, models },
          typeReader: readTypes(typePositionService.buildScope(TypePosition.request, models)),
        };
      };
      const modelRef = (name: string): IModelTypeReference => ({
        kind: TypeReferenceKind.model,
        name,
        isNullable: false,
        isEmptyObject: false,
      });
      const scalarComposition = (
        composedModels: IModelTypeReference[],
        unmergedTypes: TypeReference[],
      ): IObjectTypeReference => composedObject({ properties: [], composedModels, unmergedTypes });

      it('is a string for an inline string and a model of a string', () => {
        const composed = scalarComposition([modelRef('Uuid')], [text]);

        expect(service.renderValue(composed, 'zone', scalarModels())).toBe("'zone'");
      });

      it('is a string for two models of a string, one through a composition', () => {
        const composed = scalarComposition([modelRef('Uuid'), modelRef('Slug')], []);

        expect(service.renderValue(composed, 'pair', scalarModels())).toBe("'pair'");
      });

      it('is the first enum member for a string and an enum, in either order', () => {
        const inlineEnum = scalarComposition([], [text, roleEnum]);
        const modelEnum = scalarComposition([modelRef('Kind'), modelRef('Uuid')], []);

        expect(service.renderValue(inlineEnum, 'role', scalarModels())).toBe("'user'");
        expect(service.renderValue(modelEnum, 'role', scalarModels())).toBe("'user'");
      });

      it('is the string for a string and a model that is a bare empty object', () => {
        const composed = scalarComposition([modelRef('Empty')], [text]);

        expect(service.renderValue(composed, 'zone', scalarModels())).toBe("'zone'");
      });

      it('inspects only the union variant the test value uses: a later refused variant is not recorded', () => {
        const refused = scalarComposition(
          [],
          [text, { ...text, primitive: PrimitiveKind.integer }],
        );
        const union = (variants: IUnionVariantModel[]): IUnionTypeReference => ({
          kind: TypeReferenceKind.union,
          variants,
          discriminatorProperty: null,
          isExclusive: false,
          isNullable: false,
          namingOverrides: [],
        });
        const findings = (shapes: IUnwritableShape[]): ITestValueFindings => ({
          shapes,
          subject: 'parameter id of method rules.get',
          specPointer: '/paths/x',
        });
        const later: IUnwritableShape[] = [];
        const first: IUnwritableShape[] = [];

        expect(
          service.renderValue(union([unionVariant(text), unionVariant(refused)]), 'id', {
            ...scalarModels(),
            findings: findings(later),
          }),
        ).toBe("'id'");
        service.renderValue(union([unionVariant(refused), unionVariant(text)]), 'id', {
          ...scalarModels(),
          findings: findings(first),
        });

        expect(later).toEqual([]);
        expect(first).toHaveLength(1);
      });

      it('is the one member two enums share, and refuses two enums that share none', () => {
        const members = (values: string[]): IEnumTypeReference => ({
          ...roleEnum,
          members: values.map((value) => ({
            value,
            name: null,
            description: null,
            deprecation: null,
          })),
        });
        const overlapping = scalarComposition([], [members(['a', 'b']), members(['b', 'c'])]);
        const disjoint = scalarComposition([], [members(['a']), members(['b'])]);

        expect(service.renderValue(overlapping, 'role', scalarModels())).toBe("'b'");
        expect(() => service.renderValue(disjoint, 'role', scalarModels())).toThrow(
          /its enums and constants share no value/,
        );
      });
    });

    it("lists a params object's composed entries without the keys the object declares itself", () => {
      const models = [
        {
          kind: TypeReferenceKind.model,
          name: 'Base',
          isNullable: false,
          isEmptyObject: false,
        } as const,
      ];

      expect(
        service.renderComposedEntries(models, ['name'], { ...base(), includesOptional: true })
          .result,
      ).toEqual(["nickname: 'nickname'"]);
    });
  });

  it('refuses an enum with no member rather than leaving its property out', () => {
    expect(() => service.renderValue({ ...roleEnum, members: [] }, 'role', context)).toThrow(
      /an enum of string yet: it has no member to use as a test value/,
    );
  });
});

describe('TestValueService with the schema’s formats, bounds, lengths and items (F35, D41)', () => {
  let context: ITestValueContext;

  beforeAll(async () => {
    context = await buildContext();
  });

  const constrained = (
    primitive: PrimitiveKind,
    format: string | null,
    constraints: Partial<IValueConstraintsModel>,
  ): IPrimitiveTypeReference => ({
    ...text,
    primitive,
    format,
    constraints: { ...noValueConstraints, ...constraints },
  });
  const listOf = (
    items: TypeReference,
    minItems: number | null,
    maxItems: number | null,
  ): IArrayTypeReference => ({
    kind: TypeReferenceKind.array,
    items,
    minItems,
    maxItems,
    isNullable: false,
    namingOverrides: [],
  });

  it('gives a limit with minimum 1 the value 1, and a uuid, an email and a date-time their values', () => {
    expect(
      service.renderValue(
        constrained(PrimitiveKind.integer, null, { minimum: 1 }),
        'limit',
        context,
      ),
    ).toBe('1');
    expect(service.renderValue(constrained(PrimitiveKind.string, 'uuid', {}), 'id', context)).toBe(
      "'00000000-0000-4000-8000-000000000000'",
    );
    expect(service.renderValue(constrained(PrimitiveKind.string, 'email', {}), 'to', context)).toBe(
      "'user@example.com'",
    );
    expect(
      service.renderValue(constrained(PrimitiveKind.string, 'date-time', {}), 'at', context),
    ).toBe("'2024-01-01T00:00:00Z'");
  });

  it('gives a list of max(minItems, 1) items cut to maxItems, and none for maxItems 0', () => {
    expect(service.renderValue(listOf(text, 2, null), 'tags', context)).toBe("['tags', 'tags']");
    expect(service.renderValue(listOf(text, null, null), 'tags', context)).toBe("['tags']");
    expect(service.renderValue(listOf(text, null, 0), 'tags', context)).toBe('[]');
  });

  it('gives a list item its own constraints', () => {
    const codes = listOf(
      constrained(PrimitiveKind.string, null, { pattern: '^[A-Z]{3}$' }),
      2,
      null,
    );

    expect(service.renderValue(codes, 'codes', context)).toBe("['AAA', 'AAA']");
  });

  it('records a pattern with no value as a testValue shape at the spec pointer, and leaves it out', () => {
    const shapes: IUnwritableShape[] = [];
    const findings: ITestValueFindings = {
      shapes,
      subject: 'parameter code of method items.list',
      specPointer: '/paths/~1items/get/parameters/0',
    };
    const backReference = constrained(PrimitiveKind.string, null, { pattern: '^(?=b)a$' });

    expect(service.renderValue(backReference, 'code', { ...context, findings })).toBeNull();
    expect(shapes).toEqual([
      {
        kind: UnwritableShapeKind.testValue,
        specPointer: '/paths/~1items/get/parameters/0',
        configKeyPath: null,
        owner: 'F35 (phase 2)',
        description:
          'parameter code of method items.list: code is a string whose pattern ^(?=b)a$ holds a lookaround or a construct the generator writes no value for, so no test value satisfies the spec',
        userPhrase: 'the spec allows no test value for a field (`code`)',
      },
    ]);
  });

  it('throws for a pattern with no value when a test is being written, never writing a failing value', () => {
    const backReference = constrained(PrimitiveKind.string, null, { pattern: '^(?=b)a$' });

    expect(() => service.renderValue(backReference, 'code', context)).toThrow(
      /a test value for code yet: a string whose pattern .* the unwritable-shape finder refuses this before a test is written/,
    );
  });

  it('applies the format and lengths to the value of a composition of scalars', () => {
    const composed: IObjectTypeReference = {
      kind: TypeReferenceKind.object,
      properties: [],
      additionalProperties: null,
      isClosed: false,
      composedModels: [],
      unmergedTypes: [
        constrained(PrimitiveKind.string, 'email', {}),
        constrained(PrimitiveKind.string, null, { maxLength: 20 }),
      ],
      objectConstraints: null,
      description: null,
      isEmptyObject: false,
      nestedName: null,
      isNullable: false,
      namingOverrides: [],
      hasArraySuffix: false,
    };

    expect(service.renderValue(composed, 'contact', context)).toBe("'user@example.com'");
  });

  describe('gives a list no value can satisfy no valid derivation (T44-a, T44-b, ruling D4-b)', () => {
    const findingsAt = (shapes: IUnwritableShape[]): ITestValueFindings => ({
      shapes,
      subject: 'parameter tags of method items.list',
      specPointer: '/paths/~1items/get/parameters/0',
    });
    const valueless: IUnionTypeReference = {
      kind: TypeReferenceKind.union,
      variants: [],
      discriminatorProperty: null,
      isExclusive: false,
      isNullable: false,
      namingOverrides: [],
    };
    const omitted = (reason: string): ITestOmittedValue => ({
      kind: TestValueKind.omitted,
      name: 'tags',
      reason,
      subject: 'parameter tags of method items.list',
      specPointer: '/paths/~1items/get/parameters/0',
    });

    it('blocks a list that needs items but whose item has no finite value, and records nothing', () => {
      const shapes: IUnwritableShape[] = [];

      expect(
        service.renderPrunedValue(listOf(valueless, 1, null), 'tags', {
          ...context,
          findings: findingsAt(shapes),
        }).blocking,
      ).toEqual([omitted('a list of at least 1 items whose item has no finite value')]);
      expect(shapes).toEqual([]);
    });

    it('writes an empty list when the item has no value and the list may be empty', () => {
      const shapes: IUnwritableShape[] = [];

      expect(
        service.renderValue(listOf(valueless, null, null), 'tags', {
          ...context,
          findings: findingsAt(shapes),
        }),
      ).toBe('[]');
      expect(shapes).toEqual([]);
    });

    it('records the item’s own finding once, not a second one for the list', () => {
      const shapes: IUnwritableShape[] = [];
      const backReference = constrained(PrimitiveKind.string, null, { pattern: '^(?=b)a$' });

      service.renderValue(listOf(backReference, 2, null), 'tags', {
        ...context,
        findings: findingsAt(shapes),
      });

      expect(shapes).toHaveLength(1);
      expect(shapes[0]?.description).toContain('tags is a string whose pattern');
    });

    it('gives such a list no value when a test is being written, rather than throwing', () => {
      expect(service.renderValue(listOf(valueless, 1, null), 'tags', context)).toBeNull();
    });

    it('blocks minItems above maxItems, records nothing, and does not throw when a test is being written', () => {
      const shapes: IUnwritableShape[] = [];

      expect(
        service.renderPrunedValue(listOf(text, 3, 2), 'tags', {
          ...context,
          findings: findingsAt(shapes),
        }).blocking,
      ).toEqual([omitted('a list of at least 3 items and at most 2')]);
      expect(shapes).toEqual([]);
      expect(service.renderValue(listOf(text, 3, 2), 'tags', context)).toBeNull();
    });
  });

  it('takes integer when a composition of scalars has an integer and a number part', () => {
    const composed: IObjectTypeReference = {
      kind: TypeReferenceKind.object,
      properties: [],
      additionalProperties: null,
      isClosed: false,
      composedModels: [],
      unmergedTypes: [
        constrained(PrimitiveKind.number, null, { minimum: 0.5 }),
        constrained(PrimitiveKind.integer, null, {}),
      ],
      objectConstraints: null,
      description: null,
      isEmptyObject: false,
      nestedName: null,
      isNullable: false,
      namingOverrides: [],
      hasArraySuffix: false,
    };

    expect(service.renderValue(composed, 'count', context)).toBe('1');
  });
});
