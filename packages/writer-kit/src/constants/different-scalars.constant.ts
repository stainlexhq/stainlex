import {
  type IPrimitiveTypeReference,
  PrimitiveKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import type { ITestValueTypeReader } from '../ports/test-value-type-reader.port.js';

/** The number primitives, whose values are counted up. */
const numberPrimitives: readonly PrimitiveKind[] = [PrimitiveKind.integer, PrimitiveKind.number];

/** Different values of a primitive with no format and no constraint: a text with its place after it, or numbers. */
const listPlainValues = (
  { primitive, format, constraints }: IPrimitiveTypeReference,
  count: number,
  name: string,
): Array<string | number> => {
  const places = format === null && constraints === null ? [...Array(count).keys()] : [];
  if (primitive === PrimitiveKind.string) {
    return places.map((place) => (place === 0 ? name : `${name}_${String(place + 1)}`));
  }
  return numberPrimitives.includes(primitive) ? places : [];
};

/**
 * Lists different values of the type of a list's items, for a list whose items must differ (`uniqueItems`).
 *
 * @param type - the items' type.
 * @param count - how many are needed.
 * @param name - the property or parameter the list is for, which a string takes as its text.
 * @param typeReader - finds a declared enum.
 * @returns an enum's members, or `count` plain values; none for a type with no plain ones.
 */
export const listDifferentScalars = (
  type: TypeReference,
  count: number,
  name: string,
  typeReader: ITestValueTypeReader,
): Array<string | number | boolean> => {
  const itemType =
    type.kind === TypeReferenceKind.model
      ? typeReader.findDefinition(typeReader.resolveModelName(type.name))?.nonObjectType
      : type;
  if (itemType?.kind === TypeReferenceKind.enum) {
    return itemType.members.map(({ value }) => value);
  }
  return itemType?.kind === TypeReferenceKind.primitive
    ? listPlainValues(itemType, count, name)
    : [];
};
