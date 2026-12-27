import {
  type IArrayTypeReference,
  type IConstantTypeReference,
  type IEnumTypeReference,
  type IModelTypeReference,
  type IObjectTypeReference,
  type IPrimitiveTypeReference,
  type IPropertyModel,
  type IUnionTypeReference,
  PrimitiveKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import { TypePosition } from '../enums/type-position.enum.js';
import type { IComposedPart } from '../interfaces/i-composed-part.js';
import { ScalarCompositionService } from './scalar-composition.service.js';

const service = new ScalarCompositionService();

const primitive = (kind: PrimitiveKind): IPrimitiveTypeReference => ({
  kind: TypeReferenceKind.primitive,
  primitive: kind,
  format: null,
  constraints: null,
  isNullable: false,
  isRecursionCut: false,
});
const enumOf = (...values: string[]): IEnumTypeReference => ({
  kind: TypeReferenceKind.enum,
  primitive: PrimitiveKind.string,
  members: values.map((value) => ({ value, name: null, description: null, deprecation: null })),
  isNullable: false,
  isNominal: false,
  namingOverrides: [],
});
const constantOf = (value: string | number | boolean): IConstantTypeReference => ({
  kind: TypeReferenceKind.constant,
  value,
  isNullable: false,
  isNominal: false,
  isAutoFilled: false,
});
const emptyObject: IObjectTypeReference = {
  kind: TypeReferenceKind.object,
  properties: [],
  additionalProperties: null,
  isClosed: false,
  composedModels: [],
  unmergedTypes: [],
  objectConstraints: null,
  description: null,
  isEmptyObject: true,
  nestedName: null,
  isNullable: false,
  namingOverrides: [],
  hasArraySuffix: false,
};
const arrayOfString: TypeReference = {
  kind: TypeReferenceKind.array,
  items: primitive(PrimitiveKind.string),
  minItems: null,
  maxItems: null,
  isNullable: false,
  namingOverrides: [],
};
const idProperty: IPropertyModel = {
  wireName: 'id',
  type: primitive(PrimitiveKind.string),
  isRequired: true,
  description: null,
  specPointer: '',
  paginationPurpose: null,
  excludedTargets: [],
  deprecation: null,
  terraform: null,
  defaultValue: null,
  cliDataAliases: [],
  isReadOnly: false,
  isWriteOnly: false,
  example: null,
};

/** One part of a composition that is only the given non-object types, or has the given members. */
const part = (
  valueTypes: readonly TypeReference[],
  properties: readonly IPropertyModel[] = [],
): IComposedPart => ({
  label: 'part',
  properties,
  additionalProperties: null,
  valueTypes,
  typeScope: {
    position: TypePosition.request,
    isSharedType: false,
    definitions: new Map(),
    shadowedGlobalNames: new Set(),
    sharedNamespaceModelNames: new Set(),
  },
});

describe('ScalarCompositionService', () => {
  it('has no outcome for a composition with no scalar part, which is an object as usual', () => {
    expect(service.resolveScalarComposition([part([])])).toBeNull();
  });

  describe('of lists only (an allOf of arrays)', () => {
    const listOf = (
      items: TypeReference,
      minItems: number | null,
      maxItems: number | null,
    ): IArrayTypeReference => ({ ...arrayOfString, items, minItems, maxItems });
    const modelOf = (name: string): IModelTypeReference => ({
      kind: TypeReferenceKind.model,
      name,
      isNullable: false,
      isEmptyObject: false,
    });

    it('is the one list of the parts, with the largest minItems and the smallest maxItems', () => {
      const string = primitive(PrimitiveKind.string);
      const composed = service.resolveScalarComposition([
        part([listOf(string, null, 10), listOf(string, 1, null), listOf(string, 2, 5)]),
      ]);

      expect(composed).toEqual({ valueType: listOf(string, 2, 5), refusal: null });
    });

    it('narrows the items of the parts to the one scalar they share', () => {
      const composed = service.resolveScalarComposition([
        part([listOf(enumOf('a', 'b'), null, null), listOf(enumOf('b', 'c'), null, null)]),
      ]);

      expect(composed?.valueType).toEqual(listOf(constantOf('b'), null, null));
    });

    it('refuses lists whose items share no value, or are not scalars', () => {
      const disjoint = service.resolveScalarComposition([
        part([listOf(enumOf('a'), null, null), listOf(enumOf('b'), null, null)]),
      ]);
      const nested = service.resolveScalarComposition([
        part([arrayOfString, listOf(arrayOfString, null, null)]),
      ]);

      expect(disjoint).toEqual({
        valueType: null,
        refusal: "its list parts' items conflict: its enums and constants share no value",
      });
      expect(nested).toEqual({
        valueType: null,
        refusal: 'its list parts have items that are not all scalars or the same type',
      });
    });

    it('keeps the one item type of lists that declare the same items, whatever it is (task 500)', () => {
      const bindings = listOf(modelOf('Binding'), 2, null);
      const composed = service.resolveScalarComposition([
        part([bindings, listOf(modelOf('Binding'), null, 3)]),
      ]);

      expect(composed).toEqual({ valueType: listOf(modelOf('Binding'), 2, 3), refusal: null });
    });

    it('keeps the one item type of lists whose inline-object items differ only in their description (task 432)', () => {
      const item: IObjectTypeReference = {
        ...emptyObject,
        isEmptyObject: false,
        properties: [idProperty],
      };
      const composed = service.resolveScalarComposition([
        part([
          listOf({ ...item, description: 'One.' }, null, null),
          listOf({ ...item, description: 'Two.' }, null, null),
        ]),
      ]);

      expect(composed).toEqual({
        valueType: listOf({ ...item, description: 'One.' }, null, null),
        refusal: null,
      });
    });

    it('still refuses lists whose items differ and are not scalars', () => {
      const composed = service.resolveScalarComposition([
        part([listOf(modelOf('Binding'), null, null), listOf(modelOf('Other'), null, null)]),
      ]);

      expect(composed?.valueType).toBeNull();
    });

    it('ignores an empty object beside the lists, which says nothing about a value', () => {
      const composed = service.resolveScalarComposition([part([arrayOfString, emptyObject])]);

      expect(composed).toEqual({ valueType: arrayOfString, refusal: null });
    });

    it('refuses a list beside own properties, which no object literal satisfies', () => {
      expect(service.resolveScalarComposition([part([arrayOfString], [idProperty])])).toEqual({
        valueType: null,
        refusal: 'a list is composed with own properties',
      });
    });
  });

  describe('of parts that are neither all lists nor all scalars', () => {
    const unionOf = (...types: TypeReference[]): IUnionTypeReference => ({
      kind: TypeReferenceKind.union,
      variants: types.map((type) => ({
        name: 'Variant',
        type,
        discriminatorValue: null,
        deprecation: null,
        reference: null,
        excludedTargets: [],
        namingOverrides: [],
      })),
      discriminatorProperty: null,
      isExclusive: false,
      isNullable: false,
      namingOverrides: [],
    });
    const notAllObjects = 'its parts are not all objects, lists or scalars';
    const string = primitive(PrimitiveKind.string);

    it('refuses two unions of non-objects, and a list beside a union', () => {
      const textOrCount = unionOf(string, primitive(PrimitiveKind.integer));

      expect(service.resolveScalarComposition([part([textOrCount, unionOf(string)])])).toEqual({
        valueType: null,
        refusal: notAllObjects,
      });
      expect(service.resolveScalarComposition([part([arrayOfString, textOrCount])])).toEqual({
        valueType: null,
        refusal: notAllObjects,
      });
    });

    it('has no outcome for a model reference, which may be an alias of an object model', () => {
      const model: IModelTypeReference = {
        kind: TypeReferenceKind.model,
        name: 'Base',
        isNullable: false,
        isEmptyObject: false,
      };

      expect(service.resolveScalarComposition([part([model])])).toBeNull();
      expect(service.resolveScalarComposition([part([unionOf(model, emptyObject)])])).toBeNull();
    });

    it('has no outcome for a union of objects, which spreads into the object literal', () => {
      expect(service.resolveScalarComposition([part([unionOf(emptyObject)])])).toBeNull();
    });
  });

  it('is the primitive itself when every scalar part is the same primitive kind', () => {
    const string = primitive(PrimitiveKind.string);

    expect(service.resolveScalarComposition([part([string, string])])).toEqual({
      valueType: string,
      refusal: null,
    });
  });

  it('counts an integer and a number as one kind, since TypeScript writes both as number', () => {
    const outcome = service.resolveScalarComposition([
      part([primitive(PrimitiveKind.integer), primitive(PrimitiveKind.number)]),
    ]);

    expect(outcome?.refusal).toBeNull();
  });

  it('refuses scalar parts of different kinds: a string and an integer, a string and a boolean constant', () => {
    const different = 'its scalar parts are of different types';

    expect(
      service.resolveScalarComposition([
        part([primitive(PrimitiveKind.string), primitive(PrimitiveKind.integer)]),
      ]),
    ).toEqual({ valueType: null, refusal: different });
    expect(
      service.resolveScalarComposition([part([primitive(PrimitiveKind.string), constantOf(true)])]),
    ).toEqual({ valueType: null, refusal: different });
  });

  it('is the first member the enums and constants share, as a constant', () => {
    const shared = service.resolveScalarComposition([
      part([primitive(PrimitiveKind.string), enumOf('a', 'b'), enumOf('b', 'c'), constantOf('b')]),
    ]);

    expect(shared).toEqual({ valueType: constantOf('b'), refusal: null });
  });

  it('refuses enums and constants that share no value', () => {
    const none = 'its enums and constants share no value';

    expect(service.resolveScalarComposition([part([enumOf('a'), enumOf('b')])])).toEqual({
      valueType: null,
      refusal: none,
    });
    expect(service.resolveScalarComposition([part([enumOf('a', 'b'), constantOf('z')])])).toEqual({
      valueType: null,
      refusal: none,
    });
  });

  it('refuses a scalar composed with an array, a union or a part that has properties', () => {
    const mixed = 'a scalar is composed with an object, array, union or model part';
    const string = primitive(PrimitiveKind.string);

    expect(service.resolveScalarComposition([part([string, arrayOfString])])).toEqual({
      valueType: null,
      refusal: mixed,
      hasNoDerivation: true,
    });
    expect(service.resolveScalarComposition([part([string]), part([], [idProperty])])).toEqual({
      valueType: null,
      refusal: mixed,
      hasNoDerivation: true,
    });
  });

  it('takes a bare empty object as no constraint: string & {} is the string', () => {
    const string = primitive(PrimitiveKind.string);

    expect(service.resolveScalarComposition([part([string, emptyObject])])).toEqual({
      valueType: string,
      refusal: null,
    });
  });
});
