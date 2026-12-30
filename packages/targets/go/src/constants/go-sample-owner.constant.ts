import {
  type IMethodModel,
  type IModelDefinition,
  type IPropertyModel,
  orderSchemaFields,
  ParameterLocation,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { type ITestObjectValue, TestValueKind } from '@stainlex/writer-kit';

import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoExampledField } from '../interfaces/i-go-exampled-field.js';
import type { IGoParamsField } from '../interfaces/i-go-params-field.js';
import type { IGoSampleOwner } from '../interfaces/i-go-sample-owner.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import type { IGoTestValueSource } from '../interfaces/i-go-test-value-source.js';
import { toParamFormScope } from './go-params-scope.constant.js';
import { listRequestProperties } from './go-written-scope.constant.js';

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

/**
 * Lists the fields of a params struct a call can set, in its order: v2 sends a constant itself.
 *
 * @param properties - the properties of the model or the inline object.
 * @param context - the SDK.
 * @returns the fields.
 */
export const listStructFields = (
  properties: readonly IPropertyModel[],
  { model, namingContext }: IGoSdkContext,
): IGoExampledField[] => {
  const isV2 = namingContext.surface === GoSurface.v2;
  const fields = listRequestProperties(properties)
    .filter(({ type }) => !(isV2 && type.kind === TypeReferenceKind.constant))
    .map((property) => ({
      ...property,
      name: property.wireName,
      location: ParameterLocation.body,
    }));
  return orderSchemaFields(fields, model.sortsSchemaProperties);
};
