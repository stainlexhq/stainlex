import {
  type IMethodModel,
  type IModelTypeReference,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

/** The types a type is made of, but for a declared model's fields. */
const listHeldTypes = (type: TypeReference): readonly TypeReference[] => {
  if (type.kind === TypeReferenceKind.array) {
    return [type.items];
  }
  if (type.kind === TypeReferenceKind.union) {
    return type.variants.map((variant) => variant.type);
  }
  return type.kind === TypeReferenceKind.object
    ? [
        ...type.properties.map((property) => property.type),
        ...type.composedModels,
        ...(type.additionalProperties === null ? [] : [type.additionalProperties]),
      ]
    : [];
};

/** The model references a type holds itself, at any depth, that name a params model in place of the spec's model. */
const listSwappedIn = (type: TypeReference): IModelTypeReference[] => {
  if (type.kind === TypeReferenceKind.model) {
    return type.specModelName === undefined ? [] : [type];
  }
  return listHeldTypes(type).flatMap(listSwappedIn);
};

/**
 * Lists the references of a method's request that name a params model in place of the spec's model (`param_model`).
 *
 * @param method - a written method.
 * @returns the references, each with the spec's model in `specModelName`.
 */
export const listSwappedModels = ({
  parameters,
  paramsComposedModels,
}: IMethodModel): IModelTypeReference[] =>
  [...parameters.map(({ type }) => type), ...paramsComposedModels].flatMap(listSwappedIn);
