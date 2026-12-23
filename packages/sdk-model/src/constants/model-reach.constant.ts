import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IModelDefinition } from '../interfaces/i-model-definition.js';
import type { IObjectTypeReference } from '../interfaces/i-object-type-reference.js';
import type { TypeReference } from '../interfaces/i-type-reference.js';

/**
 * Lists the types an inline object's or an object model's parts name: its composed models, its
 * unmerged parts, its fields and its extra properties.
 *
 * @param parts - an inline object type or an object model.
 * @returns the part types, in that order.
 */
export const listPartTypes = (parts: IObjectTypeReference | IModelDefinition): TypeReference[] => [
  ...parts.composedModels,
  ...parts.unmergedTypes,
  ...parts.properties.map(({ type }) => type),
  ...(parts.additionalProperties === null ? [] : [parts.additionalProperties]),
];

/**
 * Lists the declared models a type names directly or through its inline parts (array items, union
 * variants, an inline object's parts), stopping at each model it names.
 *
 * @param type - a type.
 * @returns the model names, in the order the type reaches them.
 */
export const listNamedModels = (type: TypeReference): string[] => {
  switch (type.kind) {
    case TypeReferenceKind.model:
      return [type.name];
    case TypeReferenceKind.array:
      return listNamedModels(type.items);
    case TypeReferenceKind.object:
      return listPartTypes(type).flatMap((part) => listNamedModels(part));
    case TypeReferenceKind.union:
      return type.variants.flatMap((variant) => listNamedModels(variant.type));
    case TypeReferenceKind.primitive:
    case TypeReferenceKind.enum:
    case TypeReferenceKind.constant:
      return [];
  }
};
