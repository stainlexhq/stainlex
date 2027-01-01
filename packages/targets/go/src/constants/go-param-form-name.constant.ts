import { type IModelDefinition, ModelWireUse } from '@stainlex/sdk-model';

import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { GoNamingService } from '../services/go-naming.service.js';
import { paramFormSuffix } from './go-params-scope.constant.js';
import { isWrittenModel } from './go-written-scope.constant.js';

/**
 * Whether a written model's `param_model` names a model, which is then that model's request form. The link of
 * a model that is a params model itself does not count, as a written SDK model drops it
 * (`settleModelParamsFields`), so a model reads alike before and after.
 *
 * @param modelName - a declared model's name.
 * @param models - the declared models.
 * @returns whether the config names it as a params model.
 */
const isLinkedParamsModel = (modelName: string, models: readonly IModelDefinition[]): boolean => {
  const links = models.filter(
    (definition) => definition.paramsModelName !== null && isWrittenModel(definition),
  );
  return links.some(
    ({ name, paramsModelName }) =>
      paramsModelName === modelName && !links.some((link) => link.paramsModelName === name),
  );
};

/** The names a model's params form takes: its own, and that of an inline object in each of its fields. */
const listFormNames = (
  { name, properties }: IModelDefinition,
  { namingContext }: IGoTypeContext,
  goNamingService: GoNamingService,
): string[] => [
  `${name}${paramFormSuffix}`,
  ...properties.flatMap(({ wireName }) =>
    [
      goNamingService.toExportedName(wireName, namingContext),
      goNamingService.toListItemName(wireName, namingContext),
    ].map((fieldName) => `${name}${fieldName}${paramFormSuffix}`),
  ),
];

/**
 * Whether a declared model's params form is named as the model is, with no suffix: a `param_model` names it,
 * and no other type takes the name, which would be its own response struct, another model's params form or
 * the struct of an inline object in one. `NameCollisionService` finds any other clash.
 *
 * @param modelName - the model's name.
 * @param context - the SDK model and its naming.
 * @param goNamingService - names an inline object after its field.
 * @returns whether it is.
 */
export const isParamFormNamedAsModel = (
  modelName: string,
  context: IGoTypeContext,
  goNamingService: GoNamingService,
): boolean => {
  const { models } = context.model;
  return (
    isLinkedParamsModel(modelName, models) &&
    models.every((definition) =>
      definition.name === modelName
        ? definition.wireUse === ModelWireUse.request
        : definition.wireUse === ModelWireUse.response ||
          !modelName.startsWith(definition.name) ||
          !listFormNames(definition, context, goNamingService).includes(modelName),
    )
  );
};
