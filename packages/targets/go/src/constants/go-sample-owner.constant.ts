import {
  type IModelDefinition,
  ModelWireUse,
  ParameterLocation,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import type { IGoSampleField } from '../interfaces/i-go-sample-field.js';
import type { IGoSampleOwner } from '../interfaces/i-go-sample-owner.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import { toParamFormScope } from './go-params-scope.constant.js';

/**
 * The params form of a declared model, as the struct that holds a sample's fields.
 *
 * @param definition - the model.
 * @returns the struct.
 */
export const toFormOwner = (definition: IModelDefinition): IGoSampleOwner => ({
  enumOwnerName: definition.name,
  scope: toParamFormScope(definition),
});

/**
 * The one field a v2 params struct holds a whole body in (`findWholeBodyModelName`).
 *
 * @param modelName - the body's model.
 * @returns the field, a required one of the model's type.
 */
export const toWholeBodyField = (modelName: string): IGoSampleField => ({
  wireName: modelName,
  name: modelName,
  type: {
    kind: TypeReferenceKind.model,
    name: modelName,
    isNullable: false,
    isEmptyObject: false,
  },
  isRequired: true,
  description: null,
  deprecation: null,
  location: ParameterLocation.body,
});

/**
 * Reads the declared models as a v2 SDK writes them where a body is held whole: the SDK model flattens that
 * body, so it counts the body's model and those it holds as used by responses alone, though the SDK declares
 * their params forms (`GoWriter.toWrittenModel`).
 *
 * @param context - the SDK.
 * @returns the SDK, each response model used by requests too.
 */
export const withRequestForms = (context: IGoSdkContext): IGoSdkContext => ({
  ...context,
  model: {
    ...context.model,
    models: context.model.models.map((definition) =>
      definition.wireUse === ModelWireUse.response
        ? { ...definition, wireUse: ModelWireUse.both }
        : definition,
    ),
  },
});
