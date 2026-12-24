import {
  type IObjectTypeReference,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

/**
 * Writes a type as a Param form holds it, at every depth: each nested object moves from the
 * model's namespace to the Param form's (`EveryoneRule.Meta.Inner` becomes
 * `EveryoneRuleParam.Meta.Inner`) and leaves out its `readOnly` fields, as the Param form does.
 */
export function toParamFormType(
  type: TypeReference,
  fromRoot: string,
  toRoot: string,
): TypeReference {
  switch (type.kind) {
    case TypeReferenceKind.array:
      return { ...type, items: toParamFormType(type.items, fromRoot, toRoot) };
    case TypeReferenceKind.union:
      return {
        ...type,
        variants: type.variants.map((variant) => ({
          ...variant,
          type: toParamFormType(variant.type, fromRoot, toRoot),
        })),
      };
    case TypeReferenceKind.object:
      return toParamFormObject(type, fromRoot, toRoot);
    case TypeReferenceKind.primitive:
    case TypeReferenceKind.model:
    case TypeReferenceKind.enum:
    case TypeReferenceKind.constant:
      return type;
  }
}

/** Writes an inline object, and the nested types its parts hold, as a Param form holds them. */
function toParamFormObject(
  type: IObjectTypeReference,
  fromRoot: string,
  toRoot: string,
): IObjectTypeReference {
  const toParamForm = (part: TypeReference): TypeReference =>
    toParamFormType(part, fromRoot, toRoot);
  const { nestedName, additionalProperties } = type;
  const [rootName, ...innerNames] = nestedName?.parentNames ?? [];
  return {
    ...type,
    properties: type.properties
      .filter(({ isReadOnly }) => !isReadOnly)
      .map((property) => ({ ...property, type: toParamForm(property.type) })),
    additionalProperties: additionalProperties === null ? null : toParamForm(additionalProperties),
    unmergedTypes: type.unmergedTypes.map(toParamForm),
    nestedName:
      nestedName === null || rootName !== fromRoot
        ? nestedName
        : { ...nestedName, parentNames: [toRoot, ...innerNames] },
  };
}
