import type { IJsonObject } from '@stainlex/config';

import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IMethodModel } from '../interfaces/i-method-model.js';
import type { IModelDefinition } from '../interfaces/i-model-definition.js';
import type { IPropertyModel } from '../interfaces/i-property-model.js';
import type { TypeReference } from '../interfaces/i-type-reference.js';
import {
  isParameterRequiredInSignature,
  isParamsField,
  isPositionalArgument,
} from './parameter-presence.constant.js';
import { isSpreadBody } from './whole-body-placement.constant.js';

/** Lists the required fields of a declared model, those of its parts included, that the params leave out. */
function listMissingModelFields(
  modelName: string,
  models: readonly IModelDefinition[],
  params: IJsonObject,
  enclosingNames: readonly string[],
): string[] {
  const model = models.find(({ name }) => name === modelName);
  if (model === undefined || enclosingNames.includes(modelName)) {
    return [];
  }
  const names = [...enclosingNames, modelName];
  const partTypes = [
    ...model.composedModels,
    ...model.unmergedTypes,
    ...(model.nonObjectType === null ? [] : [model.nonObjectType]),
  ];
  return [
    ...(model.aliasOf === null ? [] : listMissingModelFields(model.aliasOf, models, params, names)),
    ...listMissingProperties(model.properties, params),
    ...partTypes.flatMap((type) => listMissingTypeFields(type, models, params, names)),
  ];
}

/**
 * Lists the required fields of a composed part that the params leave out: for a union, those of the variant
 * the params come closest to, so params that fit any one variant leave out none.
 */
function listMissingTypeFields(
  type: TypeReference,
  models: readonly IModelDefinition[],
  params: IJsonObject,
  enclosingNames: readonly string[],
): string[] {
  if (type.kind === TypeReferenceKind.model) {
    return listMissingModelFields(type.name, models, params, enclosingNames);
  }
  if (type.kind === TypeReferenceKind.union) {
    const missingByVariant = type.variants.map((variant) =>
      listMissingTypeFields(variant.type, models, params, enclosingNames),
    );
    return missingByVariant.reduce(
      (closest, missing) => (missing.length < closest.length ? missing : closest),
      missingByVariant[0] ?? [],
    );
  }
  if (type.kind !== TypeReferenceKind.object) {
    return [];
  }
  return [
    ...listMissingProperties(type.properties, params),
    ...[...type.composedModels, ...type.unmergedTypes].flatMap((part) =>
      listMissingTypeFields(part, models, params, enclosingNames),
    ),
  ];
}

/** Lists the required properties, less the read-only ones a request never holds, that the params leave out. */
function listMissingProperties(
  properties: readonly IPropertyModel[],
  params: IJsonObject,
): string[] {
  return properties
    .filter(
      ({ isReadOnly, isRequired, wireName }) =>
        isRequired && !isReadOnly && params[wireName] === undefined,
    )
    .map(({ wireName }) => wireName);
}

/**
 * Lists the fields a method's body requires of the declared models it composes
 * (`IMethodModel.paramsComposedModels`) that a README example's params leave out. A declared union among
 * them asks for one variant's fields, that of the variant the params come closest to.
 *
 * @param method - the method.
 * @param models - every declared model.
 * @param params - the example's params, by wire name.
 * @returns the wire names, in composition order, each once.
 */
const listMissingComposedBodyFieldNames = (
  method: IMethodModel,
  models: readonly IModelDefinition[],
  params: IJsonObject,
): string[] => [
  ...new Set(
    method.paramsComposedModels.flatMap(({ name }) =>
      listMissingModelFields(name, models, params, []),
    ),
  ),
];

/**
 * Lists the wire names of the params a README example must give and does not: each positional argument, each
 * params field the signature requires, soft-required ones included, and the required fields of the declared
 * models a body composes (R-I). A constant the SDK fills in is neither, nor is a body spread into its variants,
 * whose fields the example gives instead (which variant they fit is the example author's to choose).
 *
 * @param method - the method.
 * @param models - every declared model.
 * @param params - the example's params, by wire name.
 * @returns the names, the parameters' first, each once.
 */
export const listMissingParamNames = (
  method: IMethodModel,
  models: readonly IModelDefinition[],
  params: IJsonObject,
): string[] => {
  const missingParameters = method.parameters.filter(
    (parameter) =>
      !isSpreadBody(method, parameter) &&
      (isPositionalArgument(parameter) ||
        (isParamsField(parameter) && isParameterRequiredInSignature(parameter))) &&
      params[parameter.wireName] === undefined,
  );
  return [
    ...new Set([
      ...missingParameters.map(({ wireName }) => wireName),
      ...listMissingComposedBodyFieldNames(method, models, params),
    ]),
  ];
};
