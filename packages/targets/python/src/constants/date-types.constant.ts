import { PrimitiveKind, type TypeReference, TypeReferenceKind } from '@stainlex/sdk-model';

import type { IPythonImport } from '../interfaces/i-python-import.js';
import { dateFormat, dateTimeFormat } from './formatted-param.constant.js';
import { toPythonName } from './python-identifier.constant.js';
import { pythonImports } from './python-imports.constant.js';
import { pythonTarget } from './python-target.constant.js';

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

/** Whether a type holds a string of a format, as `holdsDate` reads it. */
function holdsFormat(type: TypeReference, format: string): boolean {
  const isOfFormat =
    type.kind === TypeReferenceKind.primitive &&
    type.primitive === PrimitiveKind.string &&
    type.format === format;
  return isOfFormat || listChildTypes(type).some((child) => holdsFormat(child, format));
}

/**
 * Says whether a type holds a `date` string, through properties, list items, map values and
 * union variants, without following into declared models.
 *
 * @param type - the type.
 * @returns `true` when a `date` string is reached.
 */
export const holdsDate = (type: TypeReference): boolean => holdsFormat(type, dateFormat);

/** Lists the Python names of the fields of every inline object a type holds. */
function listHeldFieldNames(type: TypeReference): string[] {
  const names =
    type.kind === TypeReferenceKind.object
      ? type.properties.map(({ wireName }) => toPythonName(wireName))
      : [];
  return [...names, ...listChildTypes(type).flatMap(listHeldFieldNames)];
}

/**
 * Finds the import of the whole `datetime` module that a model module names its dates and date-times
 * through: when one of its classes has a field named as a type it uses, `date` or `datetime`, whose `None`
 * default hides the type from every field of the class. O imports the module whole in a params type with
 * such a field (`O types/schedule_for_stop_retrieve_params.py:5,15@b90fe1f`); in a model it is UNCONFIRMED.
 * A field named `datetime` hides the module too, so the module then has a name no field can have.
 *
 * @param fieldNames - the names of the root class's own fields, none for a root that is no class.
 * @param types - the types the module's root holds.
 * @returns the import, or `null` when no field hides a type the module uses.
 */
export function findDatetimeModuleImport(
  fieldNames: readonly string[],
  types: readonly TypeReference[],
): IPythonImport | null {
  const names = [...fieldNames.map(toPythonName), ...types.flatMap(listHeldFieldNames)];
  const usedTypeNames = [
    ...(types.some(holdsDate) ? ['date'] : []),
    ...(types.some((type) => holdsFormat(type, dateTimeFormat)) ? ['datetime'] : []),
  ];
  if (!usedTypeNames.some((typeName) => names.includes(typeName))) {
    return null;
  }
  return names.includes('datetime')
    ? pythonImports.aliasedDatetimeModule
    : pythonImports.datetimeModule;
}
