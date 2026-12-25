import { ParameterLocation } from '../enums/parameter-location.enum.js';
import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IComposedBodyField } from '../interfaces/i-composed-body-field.js';
import type { IMethodModel } from '../interfaces/i-method-model.js';
import type { IModelDefinition } from '../interfaces/i-model-definition.js';
import type { TypeReference } from '../interfaces/i-type-reference.js';

/** Lists the fields a declared model gives, once however often it is composed (an alias's are its target's). */
function listModelFields(
  modelName: string,
  models: readonly IModelDefinition[],
  visitedNames: Set<string>,
): IComposedBodyField[] {
  const model = models.find(({ name }) => name === modelName);
  if (model === undefined || visitedNames.has(modelName)) {
    return [];
  }
  visitedNames.add(modelName);
  const partTypes = [
    ...model.composedModels,
    ...model.unmergedTypes,
    ...(model.nonObjectType === null ? [] : [model.nonObjectType]),
  ];
  return [
    ...(model.aliasOf === null ? [] : listModelFields(model.aliasOf, models, visitedNames)),
    ...model.properties.map((property) => ({ property, model })),
    ...partTypes.flatMap((type) => listTypeFields(type, models, visitedNames)),
  ];
}

/** Lists the fields a composed part gives: a model's, an inline object's, or every variant's of a union. */
function listTypeFields(
  type: TypeReference,
  models: readonly IModelDefinition[],
  visitedNames: Set<string>,
): IComposedBodyField[] {
  if (type.kind === TypeReferenceKind.model) {
    return listModelFields(type.name, models, visitedNames);
  }
  if (type.kind === TypeReferenceKind.union) {
    return type.variants.flatMap((variant) => listTypeFields(variant.type, models, visitedNames));
  }
  if (type.kind !== TypeReferenceKind.object) {
    return [];
  }
  return [
    ...type.properties.map((property) => ({ property, model: null })),
    ...[...type.composedModels, ...type.unmergedTypes].flatMap((part) =>
      listTypeFields(part, models, visitedNames),
    ),
  ];
}

/**
 * Lists the fields a method's body takes from the declared models it composes
 * (`IMethodModel.paramsComposedModels`), which no parameter lists: each model's own properties, those
 * of the models it composes in turn, and those of every variant of a union among them (a `oneOf`).
 *
 * @param method - the method.
 * @param models - every declared model.
 * @returns the fields, in composition order; a name two parts declare is listed for each. None for a
 *   body that composes no model.
 */
export const listComposedBodyFields = (
  method: IMethodModel,
  models: readonly IModelDefinition[],
): IComposedBodyField[] => {
  const visitedNames = new Set<string>();
  return method.paramsComposedModels.flatMap(({ name }) =>
    listModelFields(name, models, visitedNames),
  );
};

/**
 * Lists the wire names of a composed body's fields (`listComposedBodyFields`) that no parameter of the
 * body has, each once: the names a README example gives beside the method's parameters.
 *
 * @param method - the method.
 * @param models - every declared model.
 * @returns the names, in composition order.
 */
export const listComposedBodyFieldNames = (
  method: IMethodModel,
  models: readonly IModelDefinition[],
): string[] => {
  const ownNames = method.parameters
    .filter(({ location }) => location === ParameterLocation.body)
    .map(({ wireName }) => wireName);
  return [
    ...new Set(listComposedBodyFields(method, models).map(({ property }) => property.wireName)),
  ].filter((name) => !ownNames.includes(name));
};
