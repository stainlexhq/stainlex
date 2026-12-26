import type { IParameterModel } from '@stainlex/sdk-model';

/**
 * What a request flag is mapped from: a method's parameter, or a property of a model its body composes,
 * which travels as a body field of its own (`IMethodModel.paramsComposedModels`).
 */
export type ICliFlagField = Pick<
  IParameterModel,
  | 'cliDataAliases'
  | 'contentMediaType'
  | 'deprecation'
  | 'description'
  | 'isRequired'
  | 'isSoftRequired'
  | 'location'
  | 'name'
  | 'type'
  | 'wireName'
>;
