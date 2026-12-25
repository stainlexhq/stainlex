import type { IParameterModel } from './i-parameter-model.js';
import type { IModelTypeReference } from './i-model-type-reference.js';
import type { IObjectConstraintsModel } from './i-object-constraints-model.js';

/**
 * The parameters built for one method, with the name of the one that holds a body that is not an
 * object (F6).
 *
 * @remarks
 * Returned by `MethodParameterService.buildParameters` as one result, because the body parameter's
 * name is decided while the body's parameters are built and the method model needs both.
 */
export interface IMethodParameters {
  /** Every parameter, positional ones first in argument order, then the rest in spec order. */
  parameters: IParameterModel[];
  /** The body parameter's name when the body is not an object, else `null`. */
  bodyParameterName: string | null;
  /**
   * The declared models an object body composes through `allOf`, in `allOf` order; empty for any
   * other body (F7).
   */
  composedModels: readonly IModelTypeReference[];
  /**
   * The declared model an object body whose fields are parameters is a `$ref` to, directly; `null`
   * for any other body (task 639).
   */
  bodyModelName: string | null;
  /** Whether `additionalProperties: false` closes that object body; `false` for any other body. */
  isBodyClosed: boolean;
  /**
   * What an object body whose fields are parameters says of its properties as a whole; `null` for
   * any other body, or one that says nothing (T4).
   */
  objectConstraints: IObjectConstraintsModel | null;
}
