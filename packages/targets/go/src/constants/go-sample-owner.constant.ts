import {
  type IMethodModel,
  type IModelDefinition,
  ModelWireUse,
  ParameterLocation,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { type ITestObjectValue, TestValueKind } from '@stainlex/writer-kit';

import type { IGoParamsField } from '../interfaces/i-go-params-field.js';
import type { IGoSampleOwner } from '../interfaces/i-go-sample-owner.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import type { IGoTestValueSource } from '../interfaces/i-go-test-value-source.js';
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
export const toWholeBodyField = (modelName: string): IGoParamsField => ({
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
  isWholeBody: true,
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

/**
 * The value of a body held whole: an object of the body parameters the source sets.
 *
 * @param method - the method.
 * @param source - where the values come from.
 * @returns the object.
 */
export const toWholeBodyValue = (
  { parameters }: IMethodModel,
  source: IGoTestValueSource,
): ITestObjectValue => {
  const sent = parameters.filter(
    (parameter) =>
      parameter.location === ParameterLocation.body &&
      (parameter.isRequired || source.includesOptional) &&
      source.isSet(parameter),
  );
  const entries = sent.flatMap((parameter) => {
    const value = source.resolveValue(parameter);
    return value === null ? [] : [{ wireName: parameter.wireName, value, isOptional: false }];
  });
  return { kind: TestValueKind.object, entries };
};
