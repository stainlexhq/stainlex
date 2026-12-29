import { PrimitiveKind, type TypeReference, TypeReferenceKind } from '@stainlex/sdk-model';

import { dateFormat } from './formatted-param.constant.js';
import { toPythonName } from './python-identifier.constant.js';
import { pythonTarget } from './python-target.constant.js';

/** The name of a date's type, which a class field of the same name hides. */
const dateTypeName = 'date';

/**
 * Lists the types a type holds directly: properties, map values, items and variants.
 *
 * @param type - the type.
 * @returns the types Python writes, in order.
 */
export function listChildTypes(type: TypeReference): TypeReference[] {
  if (type.kind === TypeReferenceKind.object) {
    return [
      ...type.properties
        .filter(({ excludedTargets }) => !excludedTargets.includes(pythonTarget))
        .map((property) => property.type),
      ...(type.additionalProperties === null ? [] : [type.additionalProperties]),
    ];
  }
  if (type.kind === TypeReferenceKind.array) {
    return [type.items];
  }
  return type.kind === TypeReferenceKind.union
    ? type.variants
        .filter(({ excludedTargets }) => !excludedTargets.includes(pythonTarget))
        .map((variant) => variant.type)
    : [];
}

/**
 * Says whether a type holds a `date` string, through properties, list items, map values and
 * union variants, without following into declared models.
 *
 * @param type - the type.
 * @returns `true` when a `date` string is reached.
 */
export function holdsDate(type: TypeReference): boolean {
  const isDate =
    type.kind === TypeReferenceKind.primitive &&
    type.primitive === PrimitiveKind.string &&
    type.format === dateFormat;
  return isDate || listChildTypes(type).some((child) => holdsDate(child));
}

/** Whether a type holds an inline object with a field named `date`. */
function holdsDateNamedField(type: TypeReference): boolean {
  const isHolder =
    type.kind === TypeReferenceKind.object &&
    type.properties.some(({ wireName }) => toPythonName(wireName) === dateTypeName);
  return isHolder || listChildTypes(type).some((child) => holdsDateNamedField(child));
}

/**
 * Says whether a model module names its dates and date-times through the `datetime` module, imported
 * whole: it holds a date, and one of its classes has a field named `date`, whose `None` default would
 * hide the type of that name. O imports the module whole in a params type with such a field
 * (`O types/schedule_for_stop_retrieve_params.py:5,15@b90fe1f`); in a model it is UNCONFIRMED.
 *
 * @param fieldNames - the names of the root class's own fields, none for a root that is no class.
 * @param types - the types the module's root holds.
 * @returns whether the module is imported whole.
 */
export function isDatetimeModuleUsed(
  fieldNames: readonly string[],
  types: readonly TypeReference[],
): boolean {
  const isNameTaken =
    fieldNames.some((name) => toPythonName(name) === dateTypeName) ||
    types.some(holdsDateNamedField);
  return isNameTaken && types.some(holdsDate);
}
