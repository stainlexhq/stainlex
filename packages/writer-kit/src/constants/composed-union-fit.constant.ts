import { type IPropertyModel, type TypeReference, TypeReferenceKind } from '@stainlex/sdk-model';

import type { IComposedTypeSource } from '../interfaces/i-composed-type-source.js';
import type { ITestValueTypeReader } from '../ports/test-value-type-reader.port.js';

/** Lists a variant's own properties, or `null` for a variant that is no plain object. */
const listVariantProperties = (
  variant: TypeReference,
  typeReader: ITestValueTypeReader,
): readonly IPropertyModel[] | null => {
  const source =
    variant.kind === TypeReferenceKind.model
      ? typeReader.findDefinition(typeReader.resolveModelName(variant.name))
      : variant;
  return source !== undefined && 'composedModels' in source && source.composedModels.length === 0
    ? source.properties
    : null;
};

/**
 * Whether an object's own required properties are already every field some variant of a declared union it
 * composes requires, so its value fits the union with no field of a variant added.
 *
 * @param modelName - the composed model, as the object names it.
 * @param source - the object.
 * @param typeReader - finds the model and its variants.
 * @returns `true` when one variant's required fields are all the object's own; `false` for a model that is no
 *   union.
 */
export const fitsComposedUnion = (
  modelName: string,
  source: Pick<IComposedTypeSource, 'properties'>,
  typeReader: ITestValueTypeReader,
): boolean => {
  const type = typeReader.findDefinition(typeReader.resolveModelName(modelName))?.nonObjectType;
  if (type?.kind !== TypeReferenceKind.union) {
    return false;
  }
  const ownNames = source.properties
    .filter(({ isRequired }) => isRequired)
    .map(({ wireName }) => wireName);
  return type.variants.some((variant) => {
    const properties = listVariantProperties(variant.type, typeReader);
    return (
      properties?.every(({ isRequired, wireName }) => !isRequired || ownNames.includes(wireName)) ??
      false
    );
  });
};
