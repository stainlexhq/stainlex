import type { JsonValue } from '@stainlex/config';
import {
  type IDeprecationModel,
  type IPropertyModel,
  type IValueConstraintsModel,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import type { IDocumentedField } from '../interfaces/i-documented-field.js';
import type {
  ISdkJsonTypeDeclaration,
  SdkJsonConstraintValue,
} from '../interfaces/i-sdk-json-type-declaration.js';

/** A constraint before the ones the spec does not set are dropped. */
type ConstraintEntry = readonly [string, SdkJsonConstraintValue | null];

/** Lists a string's or a number's constraints under their JSON Schema names (OpenAPI 3.0's bounds). */
function listValueConstraints(constraints: IValueConstraintsModel): ConstraintEntry[] {
  return [
    ['minimum', constraints.minimum],
    ['exclusiveMinimum', constraints.isMinimumExclusive ? true : null],
    ['maximum', constraints.maximum],
    ['exclusiveMaximum', constraints.isMaximumExclusive ? true : null],
    ['minLength', constraints.minLength],
    ['maxLength', constraints.maxLength],
    ['pattern', constraints.pattern],
  ];
}

/** Lists a type's constraints: a list's length, a value's format and limits. */
function listConstraints(type: TypeReference | null): ConstraintEntry[] {
  if (type?.kind === TypeReferenceKind.array) {
    return [
      ['minItems', type.minItems],
      ['maxItems', type.maxItems],
    ];
  }
  return type?.kind === TypeReferenceKind.primitive
    ? [
        ['format', type.format],
        ...(type.constraints === null ? [] : listValueConstraints(type.constraints)),
      ]
    : [];
}

/** Writes a default as a constraint's value: a scalar as it is, a list or an object as JSON. */
function toDefault(value: JsonValue): SdkJsonConstraintValue | null {
  return typeof value === 'object' && value !== null ? JSON.stringify(value) : value;
}

/** Builds a declaration's constraints, its default last, or `undefined` when the spec sets none. */
function toConstraints(
  type: TypeReference | null,
  defaultValue: JsonValue,
): Record<string, SdkJsonConstraintValue> | undefined {
  const constraints: Record<string, SdkJsonConstraintValue> = {};
  const entries: ConstraintEntry[] = [
    ...listConstraints(type),
    ['default', toDefault(defaultValue)],
  ];
  for (const [name, value] of entries) {
    if (value !== null) {
      constraints[name] = value;
    }
  }
  return Object.keys(constraints).length === 0 ? undefined : constraints;
}

/**
 * Says how a field is deprecated in one target: its message, `true` without one, `null` when it is
 * not deprecated there.
 *
 * @param deprecation - the field's deprecation, or `null`.
 * @param target - the target, whose own message wins over the default.
 * @returns the message, `true` or `null`.
 */
function toDeprecated(deprecation: IDeprecationModel | null, target: string): string | true | null {
  const message =
    deprecation?.byTarget.find((entry) => entry.target === target)?.message ??
    deprecation?.defaultMessage ??
    null;
  return message === '' ? true : message;
}

/**
 * Writes what the SDK model says of a field, as a declaration carries it (F45, M20 task 1570).
 *
 * @param field - the field, or `null` when the SDK model has none, such as a runtime type's.
 * @param target - the target, for its deprecation message.
 * @returns the declaration's fields; one the SDK model does not set is `undefined`, so JSON leaves it out.
 */
export function toFieldDocumentation(
  field: IDocumentedField | null,
  target: string,
): Partial<ISdkJsonTypeDeclaration> {
  if (field === null) {
    return {};
  }
  const { type, description, specPointer, defaultValue = null } = field;
  return {
    nullable: type?.isNullable,
    deprecated: toDeprecated(field.deprecation, target) ?? undefined,
    docstring: description ?? undefined,
    constraints: toConstraints(type, defaultValue),
    defaultJson: typeof defaultValue === 'string' ? JSON.stringify(defaultValue) : undefined,
    oasRef: specPointer ?? undefined,
  };
}

/**
 * Lists the fields the SDK model gives a type: an object's own; none for any other.
 *
 * @param reference - the type, or `null`.
 * @returns the fields, in the shared field order.
 */
export function listDocumentedFields(reference: TypeReference | null): readonly IPropertyModel[] {
  return reference?.kind === TypeReferenceKind.object ? reference.properties : [];
}

/**
 * Finds the SDK model's type of what a list or a map holds.
 *
 * @param reference - the outer type, or `null`.
 * @returns an array's items or a map's values, else the type itself.
 */
export function toInnerReference(reference: TypeReference | null): TypeReference | null {
  if (reference?.kind === TypeReferenceKind.array) {
    return reference.items;
  }
  const isMap =
    reference?.kind === TypeReferenceKind.object &&
    reference.properties.length === 0 &&
    reference.additionalProperties !== null;
  return isMap ? reference.additionalProperties : reference;
}
