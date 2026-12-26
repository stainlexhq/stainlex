import {
  type ISdkModel,
  type IUnionTypeReference,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import { isExcludedFromCli } from '../constants/cli-written-scope.constant.js';

/**
 * Lists the values the spec gives for a type, or for each element of a list, through the models it names (ruling
 * R82). A union has them when each of its variants does.
 *
 * @param type - the parameter's or property's type.
 * @param model - the SDK model.
 * @returns the values as a user types them, each once; empty when the type takes any value.
 */
export function listAllowedValues(type: TypeReference, model: ISdkModel): string[] {
  return [...new Set(listValues(findElement(type, model, []), model, []))];
}

/** The type a declared model that is no object stands for; `null` for an object, or a model already entered. */
function findModelType(
  name: string,
  model: ISdkModel,
  enteredModels: readonly string[],
): TypeReference | null {
  return enteredModels.includes(name)
    ? null
    : (model.models.find((definition) => definition.name === name)?.nonObjectType ?? null);
}

/** What one use of a flag gives: an element of a list, else the value itself. */
function findElement(
  type: TypeReference,
  model: ISdkModel,
  enteredModels: readonly string[],
): TypeReference {
  if (type.kind === TypeReferenceKind.array) {
    return type.items;
  }
  const named =
    type.kind === TypeReferenceKind.model ? findModelType(type.name, model, enteredModels) : null;
  return type.kind === TypeReferenceKind.model && named !== null
    ? findElement(named, model, [...enteredModels, type.name])
    : type;
}

/** The values of an enum, a constant, a model of either, or a union of such types; empty for any other type. */
function listValues(
  type: TypeReference,
  model: ISdkModel,
  enteredModels: readonly string[],
): string[] {
  if (type.kind === TypeReferenceKind.enum) {
    return type.members.map(({ value }) => String(value));
  }
  if (type.kind === TypeReferenceKind.constant) {
    return [String(type.value)];
  }
  if (type.kind === TypeReferenceKind.union) {
    return listVariantValues(type, model, enteredModels);
  }
  const named =
    type.kind === TypeReferenceKind.model ? findModelType(type.name, model, enteredModels) : null;
  return type.kind === TypeReferenceKind.model && named !== null
    ? listValues(named, model, [...enteredModels, type.name])
    : [];
}

/** The values of a union's variants, when each has some. */
function listVariantValues(
  { variants }: IUnionTypeReference,
  model: ISdkModel,
  enteredModels: readonly string[],
): string[] {
  const variantValues = variants
    .filter(({ excludedTargets }) => !isExcludedFromCli(excludedTargets))
    .map(({ type }) => listValues(type, model, enteredModels));
  return variantValues.every((values) => values.length > 0) ? variantValues.flat() : [];
}
