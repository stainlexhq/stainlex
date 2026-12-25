import {
  type IObjectTypeReference,
  PrimitiveKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

/** Writes an object: a map when it lists no field and composes nothing. */
function toObjectText(type: IObjectTypeReference): string {
  const { properties, composedModels, unmergedTypes, additionalProperties } = type;
  const hasParts = [properties, composedModels, unmergedTypes].some((parts) => parts.length > 0);
  return hasParts || additionalProperties === null
    ? 'object'
    : `map of ${toInnerText(additionalProperties)}`;
}

/** Writes a scalar by its JSON name; one that may be anything has none. */
function toScalarText(primitive: PrimitiveKind): string {
  return primitive === PrimitiveKind.unknown ? 'any' : primitive;
}

/** Writes a type inside another one, in parentheses when it is a choice: `array of (Cat or Dog)`. */
function toInnerText(type: TypeReference): string {
  const text = toHttpTypeText(type);
  return type.kind === TypeReferenceKind.union ? `(${text})` : text;
}

/**
 * Writes a type as the HTTP pages show it: in words that belong to no language, over the names on the wire (F45, M20
 * task 1572). An enum is its scalar, as its values are its children.
 *
 * @param type - the SDK model's type.
 * @returns the text: `string`, `array of Pet`, `map of number`, `Cat or Dog`.
 */
export function toHttpTypeText(type: TypeReference): string {
  switch (type.kind) {
    case TypeReferenceKind.primitive:
    case TypeReferenceKind.enum:
      return toScalarText(type.primitive);
    case TypeReferenceKind.constant:
      return JSON.stringify(type.value);
    case TypeReferenceKind.model:
      return type.name;
    case TypeReferenceKind.array:
      return `array of ${toInnerText(type.items)}`;
    case TypeReferenceKind.object:
      return toObjectText(type);
    case TypeReferenceKind.union:
      return type.variants.map((variant) => toHttpTypeText(variant.type)).join(' or ');
  }
}
