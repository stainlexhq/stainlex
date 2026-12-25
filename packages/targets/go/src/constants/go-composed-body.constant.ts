import { isDeepStrictEqual } from 'node:util';

import {
  type IMethodModel,
  type IModelDefinition,
  type IModelTypeReference,
  type IParameterModel,
  type IPropertyModel,
  type IResourceModel,
  type ISdkModel,
  ParameterLocation,
} from '@stainlex/sdk-model';

import { listRequestProperties, listV2BodyFields } from './go-written-scope.constant.js';

/**
 * A model's request properties as the body fields they are sent as.
 *
 * @param properties - a declared object model's properties.
 * @returns one body field per property a request sends, in model order.
 */
export const toBodyFields = (properties: readonly IPropertyModel[]): IParameterModel[] =>
  listRequestProperties(properties).map((property) => ({
    wireName: property.wireName,
    name: property.wireName,
    specPointer: property.specPointer,
    location: ParameterLocation.body,
    type: property.type,
    contentMediaType: null,
    isRequired: property.isRequired,
    isPositional: false,
    isSoftRequired: false,
    isClientManaged: false,
    description: property.description,
    example: property.example,
    defaultValue: null,
    isDefaultSent: false,
    paginationPurpose: property.paginationPurpose,
    deprecation: property.deprecation,
    excludedTargets: property.excludedTargets,
    cliDataAliases: property.cliDataAliases,
  }));

/**
 * Whether two declarations of one field have the same type, so one Go field holds both.
 *
 * @param first - a field.
 * @param second - the other declaration of it.
 * @returns whether their types are equal in every part.
 */
export const hasSameType = (first: IParameterModel, second: IParameterModel): boolean =>
  isDeepStrictEqual(first.type, second.type);

/** One field two parts of an `allOf` declare alike: required when either part requires it. */
const mergeField = (own: IParameterModel, composed: IParameterModel): IParameterModel => ({
  ...own,
  isRequired: own.isRequired || composed.isRequired,
  description: own.description ?? composed.description,
  example: own.example ?? composed.example,
  deprecation: own.deprecation ?? composed.deprecation,
  cliDataAliases: [...new Set([...own.cliDataAliases, ...composed.cliDataAliases])],
});

/**
 * Takes one composed model's fields into the body's own, when the body redeclares some of them and
 * each alike.
 *
 * @returns the method without that composed model, or `null` when the model stays composed.
 */
const mergeComposedModel = (
  method: IMethodModel,
  reference: IModelTypeReference,
  models: readonly IModelDefinition[],
): IMethodModel | null => {
  const definition = models.find(({ name }) => name === reference.name);
  const isPlainObject =
    definition?.nonObjectType === null &&
    definition.composedModels.length === 0 &&
    definition.unmergedTypes.length === 0 &&
    definition.additionalProperties === null;
  if (!isPlainObject) {
    return null;
  }
  const ownFields = listV2BodyFields(method);
  const composedByName = new Map(
    toBodyFields(definition.properties).map((field) => [field.wireName, field]),
  );
  const redeclared = ownFields.flatMap((own) => {
    const composed = composedByName.get(own.wireName);
    return composed === undefined ? [] : [{ own, composed }];
  });
  if (
    redeclared.length === 0 ||
    !redeclared.every(({ own, composed }) => hasSameType(own, composed))
  ) {
    return null;
  }
  redeclared.forEach(({ own }) => composedByName.delete(own.wireName));
  return {
    ...method,
    parameters: [
      ...method.parameters.map((parameter) => {
        const pair = redeclared.find(({ own }) => own === parameter);
        return pair === undefined ? parameter : mergeField(pair.own, pair.composed);
      }),
      ...composedByName.values(),
    ],
    paramsComposedModels: method.paramsComposedModels.filter(
      (candidate) => candidate !== reference,
    ),
  };
};

/**
 * Gives a method one place to set each field of a composed body (M8 task 735 fix round 1).
 *
 * @remarks
 * Go would shadow a field that both the struct and a model it embeds declare: on v2 the embedded one is
 * never sent, on v1 it wins. So a composed model with a field the body redeclares alike is not
 * embedded: its fields become the body's own, required when either part of the `allOf` requires them.
 * A field redeclared with another type leaves the model composed, and `GoComposedBodyService` refuses
 * the method. A model composed twice counts once.
 *
 * @param method - a method of the SDK model.
 * @param models - every declared model.
 * @returns the method, the same object when nothing is merged, so merging twice changes nothing.
 */
export const mergeRedeclaredFields = (
  method: IMethodModel,
  models: readonly IModelDefinition[],
): IMethodModel => {
  const references = method.paramsComposedModels;
  const distinct = references.filter(
    ({ name }, index) => references.findIndex((candidate) => candidate.name === name) === index,
  );
  const deduplicated =
    distinct.length === references.length ? method : { ...method, paramsComposedModels: distinct };
  for (const reference of distinct) {
    const merged = mergeComposedModel(deduplicated, reference, models);
    if (merged !== null) {
      // The fields just taken in may be ones another composed model declares, so look at all again.
      return mergeRedeclaredFields(merged, models);
    }
  }
  return deduplicated;
};

/** A resource and its sub-resources, each method merged. */
const mergeResource = (
  resource: IResourceModel,
  models: readonly IModelDefinition[],
): IResourceModel => ({
  ...resource,
  methods: resource.methods.map((method) => mergeRedeclaredFields(method, models)),
  subresources: resource.subresources.map((subresource) => mergeResource(subresource, models)),
});

/**
 * Applies `mergeRedeclaredFields` to every method of an SDK model.
 *
 * @param model - the SDK model.
 * @returns the model Go writes its params structs from.
 */
export const mergeModelRedeclaredFields = (model: ISdkModel): ISdkModel => ({
  ...model,
  resources: model.resources.map((resource) => mergeResource(resource, model.models)),
});
