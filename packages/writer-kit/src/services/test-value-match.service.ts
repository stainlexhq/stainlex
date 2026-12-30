import {
  type IArrayTypeReference,
  type IModelTypeReference,
  type IObjectConstraintsModel,
  type IParameterModel,
  PrimitiveKind,
  type IUnionTypeReference,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { TestValueKind } from '../enums/test-value-kind.enum.js';
import type { IComposedTypeSource } from '../interfaces/i-composed-type-source.js';
import type { ITestObjectValue } from '../interfaces/i-test-object-value.js';
import type { TestValue } from '../interfaces/i-test-value.js';
import type { ScalarMatchService } from './scalar-match.service.js';

import type { ITestValueMatchScope } from '../interfaces/i-test-value-match-scope.js';

/**
 * Decides whether a structured test value may satisfy a type, as the generated tests' mock server
 * validates a request (T8b): the type, enum and constant, a string's format, pattern and lengths and
 * a number's bounds (`ScalarMatchService`); a list's items and item counts; an object's properties,
 * required names, extra properties and object keywords (T4, T5, T6); a model, through its
 * definition; a union, through its variants. A `discriminator` is ignored, as Prism ignores it.
 *
 * @remarks
 * The answer leans one way: `false` only when the value is certainly refused, so a value proved to
 * match one variant of a `oneOf` alone does. Whatever cannot be judged is accepted: an `unknown`, a
 * format of no known shape (`formatShapePatterns`), a pattern that does not compile, a model that is
 * not found or is entered again without the value going deeper, the typed extra properties of an
 * object that composes other parts, and a `oneOf` nested in a variant, read as an `anyOf`. A closed
 * object (`isClosed`) refuses a property it does not declare. A
 * `readOnly` property is not required, because the mock spec drops it from `required` (T3). A
 * parameter is judged as the text the mock coerces (D3 I2). Stateless and deterministic (P3).
 * Stainlex's own reading, UNCONFIRMED against Stainless and against Steady.
 */
export class TestValueMatchService {
  /**
   * @param scalarMatchService - judges a scalar against a primitive, an enum or a constant.
   */
  constructor(private readonly scalarMatchService: ScalarMatchService) {}

  /**
   * Whether a value may satisfy a type.
   *
   * @param value - the value.
   * @param type - the type.
   * @param matchScope - where the value is written, and whether the mock coerces it.
   * @returns `false` only when the value is certainly refused.
   */
  matches(value: TestValue, type: TypeReference, matchScope: ITestValueMatchScope): boolean {
    if (value.kind === TestValueKind.ambiguous) {
      return this.matches(value.value, type, matchScope);
    }
    if (value.kind === TestValueKind.scalar && value.value === null) {
      const isUnknown =
        type.kind === TypeReferenceKind.primitive && type.primitive === PrimitiveKind.unknown;
      return type.isNullable || isUnknown || type.kind === TypeReferenceKind.model;
    }
    return this.matchesType(value, type, matchScope);
  }

  /**
   * Takes a spec example as a test value when it is valid for the type (M2c task 123): it must match
   * as the mock validates it, with a `oneOf` matched by exactly one variant, so a value the mock
   * would refuse never reaches a test. Exclusivity is only as strict as `matches`: a variant it
   * cannot judge (a model not found, a cut recursion, `unknown`) counts as a match, which usually
   * refuses an example that is valid but can accept one that matches no variant when exactly one
   * unjudgeable variant stands in for it.
   *
   * The example is written into the test as it is, so it must also match as the target's type the
   * literal is written against accepts it (M2c task 138): without coercion, because a coerced
   * parameter's mock accepts `true` or `1689520412000` for a `string` and `'true'` for a `boolean`;
   * and with no key the type does not write (`isExcessPropertyRefused`), because the mock accepts a
   * `readOnly` key in a request and an undeclared key of an open object. A value derived from the
   * type is written in the type's own kind and keys, so only an example is judged twice. Whether
   * Stainless writes such an example converted or trimmed, or leaves it out, is UNCONFIRMED;
   * stainlex derives the value instead.
   *
   * @param example - the spec example, `IParameterModel.example` or `IPropertyModel.example`.
   * @param type - the type of the parameter or property it documents.
   * @param matchScope - where the value is written, and whether the mock coerces it; its
   *   `isOneOfExclusive` and `isFormatExact` are overridden to `true` here: a string's format is
   *   judged by its exact rule, because the loose shape lets through a value the mock refuses
   *   (`2022-01-01T00:00:Z` for a `date-time`, task 138).
   * @returns the example as a test value, or `null` when there is none or it is not valid, so the
   *   value is derived from the type as before.
   */
  toValidExample(
    example: IParameterModel['example'],
    type: TypeReference,
    matchScope: ITestValueMatchScope,
  ): TestValue | null {
    if (example === null) {
      return null;
    }
    const value = this.toExampleValue(example);
    const isMockValid = this.matches(value, type, {
      ...matchScope,
      isOneOfExclusive: true,
      isFormatExact: true,
    });
    const isLiteralValid = this.matches(value, type, {
      ...matchScope,
      isCoerced: false,
      isExcessPropertyRefused: true,
    });
    return isMockValid && isLiteralValid ? value : null;
  }

  /**
   * Whether an object value may satisfy what a composed type is made of: the object an object
   * variant is merged into (T7).
   *
   * @param value - the value.
   * @param source - the object's properties, parts and keywords.
   * @param matchScope - where the value is written, and whether the mock coerces it.
   * @returns `false` only when the value is certainly refused.
   */
  matchesSource(
    value: TestValue,
    source: IComposedTypeSource,
    matchScope: ITestValueMatchScope,
  ): boolean {
    const inner = value.kind === TestValueKind.ambiguous ? value.value : value;
    return this.matchesObjectValue(inner, source, matchScope);
  }

  /** Turns a spec example into a test value: scalars as they are, lists and objects in key order. */
  private toExampleValue(example: NonNullable<IParameterModel['example']>): TestValue {
    if (Array.isArray(example)) {
      return {
        kind: TestValueKind.list,
        items: example.map((item: IParameterModel['example']) => this.toExampleItem(item)),
      };
    }
    if (typeof example === 'object') {
      const entries = Object.entries(example).map(([wireName, item]) => ({
        wireName,
        value: this.toExampleItem(item),
        isOptional: false,
      }));
      return { kind: TestValueKind.object, entries };
    }
    return { kind: TestValueKind.scalar, value: example };
  }

  /** Turns one member of an example, which may be `null`, into a test value. */
  private toExampleItem(item: IParameterModel['example']): TestValue {
    return item === null ? { kind: TestValueKind.scalar, value: null } : this.toExampleValue(item);
  }

  /** Checks a value that is not `null` against a type, by the type's kind. */
  private matchesType(
    value: TestValue,
    type: TypeReference,
    matchScope: ITestValueMatchScope,
  ): boolean {
    switch (type.kind) {
      case TypeReferenceKind.primitive:
        return this.scalarMatchService.matchesPrimitive(
          value,
          type,
          matchScope.isCoerced,
          matchScope.isFormatExact,
        );
      case TypeReferenceKind.enum:
      case TypeReferenceKind.constant:
        return this.scalarMatchService.matchesLiteral(value, type, matchScope.isCoerced);
      case TypeReferenceKind.array:
        return this.matchesList(value, type, matchScope);
      case TypeReferenceKind.object:
        return this.matchesObjectValue(value, type, matchScope);
      case TypeReferenceKind.model:
        return this.matchesModel(value, type, matchScope);
      case TypeReferenceKind.union:
        return this.matchesUnion(value, type, matchScope);
    }
  }

  /** Checks a value against an object type: an object value whose entries satisfy it. */
  private matchesObjectValue(
    value: TestValue,
    source: IComposedTypeSource,
    matchScope: ITestValueMatchScope,
  ): boolean {
    return value.kind === TestValueKind.object && this.matchesObject(value, source, matchScope);
  }

  /** Checks a list's item count and every item. */
  private matchesList(
    value: TestValue,
    type: IArrayTypeReference,
    matchScope: ITestValueMatchScope,
  ): boolean {
    if (value.kind !== TestValueKind.list) {
      return false;
    }
    const count = value.items.length;
    const isCountHeld = count >= (type.minItems ?? 0) && count <= (type.maxItems ?? Infinity);
    const isUniqueHeld =
      type.hasUniqueItems !== true ||
      new Set(value.items.map((item) => JSON.stringify(item))).size === count;
    return (
      isCountHeld &&
      isUniqueHeld &&
      value.items.every((item) => this.matches(item, type.items, matchScope))
    );
  }

  /**
   * Checks a value against a union: some variant, or for a `oneOf` judged exclusively
   * (`isOneOfExclusive`) exactly one, because the mock refuses a value that matches two (C4).
   */
  private matchesUnion(
    value: TestValue,
    type: IUnionTypeReference,
    matchScope: ITestValueMatchScope,
  ): boolean {
    const matchedCount = type.variants.filter(({ type: variantType }) =>
      this.matches(value, variantType, matchScope),
    ).length;
    return type.isExclusive && matchScope.isOneOfExclusive ? matchedCount === 1 : matchedCount > 0;
  }

  /**
   * Checks an object's declared properties that it has, the required ones it lacks, its extra
   * properties, its composed models and other parts, and its object keywords.
   */
  private matchesObject(
    value: ITestObjectValue,
    source: IComposedTypeSource,
    matchScope: ITestValueMatchScope,
  ): boolean {
    const arePropertiesHeld = source.properties.every((property) => {
      const entry = value.entries.find(({ wireName }) => wireName === property.wireName);
      if (entry === undefined) {
        return !property.isRequired || property.isReadOnly;
      }
      const isWritten =
        !matchScope.isExcessPropertyRefused || matchScope.typeReader.isPropertyWritten(property);
      return isWritten && this.matches(entry.value, property.type, matchScope);
    });
    const arePartsHeld =
      matchScope.typeReader
        .resolveComposedModels(source.composedModels)
        .every((model) => this.matchesModel(value, model, matchScope)) &&
      source.unmergedTypes.every((part) => this.matches(value, part, matchScope));
    return (
      arePropertiesHeld &&
      arePartsHeld &&
      this.areExtrasHeld(value, source, matchScope) &&
      this.areConstraintsHeld(
        value.entries.map(({ wireName }) => wireName),
        source.objectConstraints,
      )
    );
  }

  /**
   * Checks the entries no property declares: none may be there when the object is closed (D3 I3),
   * or when excess properties are refused and the object is its own properties alone with no typed
   * `additionalProperties`, so its type (in TypeScript) has no index signature; else each must satisfy a
   * typed `additionalProperties`, only for an object that composes no other part, whose own
   * properties are then all it declares.
   */
  private areExtrasHeld(
    value: ITestObjectValue,
    source: IComposedTypeSource,
    matchScope: ITestValueMatchScope,
  ): boolean {
    const { additionalProperties, properties } = source;
    const declared = properties.map(({ wireName }) => wireName);
    const extras = value.entries.filter(({ wireName }) => !declared.includes(wireName));
    const isOwnOnly = source.composedModels.length === 0 && source.unmergedTypes.length === 0;
    const isIndexless = isOwnOnly && additionalProperties === null;
    if (source.isClosed || (matchScope.isExcessPropertyRefused && isIndexless)) {
      return extras.length === 0;
    }
    return (
      additionalProperties === null ||
      !isOwnOnly ||
      extras.every((entry) => this.matches(entry.value, additionalProperties, matchScope))
    );
  }

  /**
   * Checks an object's keywords against the names it has: `minProperties` and `maxProperties`, the
   * required names no property declares, each set of alternatives (exactly one filled for a `oneOf`,
   * at least one for an `anyOf`) and the forbidden sets.
   */
  private areConstraintsHeld(
    names: readonly string[],
    constraints: IObjectConstraintsModel | null,
  ): boolean {
    if (constraints === null) {
      return true;
    }
    const isFilled = (set: readonly string[]): boolean => set.every((name) => names.includes(name));
    const { minProperties, maxProperties } = constraints;
    const isCountHeld =
      names.length >= (minProperties ?? 0) && names.length <= (maxProperties ?? Infinity);
    const areAlternativesHeld = constraints.requiredAlternatives.every(
      ({ alternatives, isExclusive }) => {
        const filled = alternatives.filter(isFilled).length;
        return isExclusive ? filled === 1 : filled > 0;
      },
    );
    return (
      isCountHeld &&
      isFilled(constraints.undeclaredRequired) &&
      areAlternativesHeld &&
      !constraints.forbiddenSets.some(isFilled)
    );
  }

  /**
   * Checks a value against a declared model, as the test value fills it: the params model or the
   * Param form in a request scope, then the model's fields in the scope its declaration writes them
   * in (`ITestValueTypeReader.resolveFieldReader`).
   */
  private matchesModel(
    value: TestValue,
    reference: IModelTypeReference,
    matchScope: ITestValueMatchScope,
  ): boolean {
    const { typeReader, enteredModels } = matchScope;
    const name = typeReader.resolveModelName(reference.name);
    const definition = typeReader.findDefinition(name);
    if (definition === undefined || enteredModels.includes(name)) {
      return true;
    }
    const inside: ITestValueMatchScope = {
      ...matchScope,
      typeReader: typeReader.resolveFieldReader(reference.name),
      enteredModels: [...enteredModels, name],
    };
    if (definition.aliasOf !== null) {
      return this.matchesModel(value, { ...reference, name: definition.aliasOf }, inside);
    }
    if (definition.nonObjectType !== null) {
      return this.matches(value, definition.nonObjectType, inside);
    }
    return this.matchesObjectValue(value, definition, inside);
  }
}
