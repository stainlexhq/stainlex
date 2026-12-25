import type { IMethodModel, IParameterModel } from '@stainlex/sdk-model';

/**
 * The one SDK method the walking skeleton's CLI runs as a command (M8 task 728): the first method
 * the skeleton can call, found by `CliSkeletonService.findCommand`.
 */
export interface ICliSkeletonCommand {
  /** The config names of the resources from the top one down to the method's own, such as `['accounts']`. */
  resourcePath: readonly string[];
  /** The method, a plain `GET` with no query, header or body parameters and a model response. */
  method: IMethodModel;
  /** The method's path parameters, string-typed and positional in the SDK, in path order. */
  pathParameters: readonly IParameterModel[];
}
