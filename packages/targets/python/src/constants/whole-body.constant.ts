import {
  type IMethodModel,
  type IParameterModel,
  ParameterLocation,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import type { IPythonArgument } from '../interfaces/i-python-argument.js';
import type { IPythonWholeBody } from '../interfaces/i-python-whole-body.js';

/**
 * Finds the parameter holding a method's body sent whole (`IMethodModel.bodyParameterName`).
 *
 * @param method - the method.
 * @param parameters - its parameters as written (`PythonLayoutService.listWrittenParameters`).
 * @returns the parameter, or `null` when the body has fields or there is none.
 */
export const findWholeBodyParameter = (
  method: IMethodModel,
  parameters: readonly IParameterModel[],
): IParameterModel | null =>
  method.bodyParameterName === null
    ? null
    : (parameters.find(
        ({ location, wireName }) =>
          location === ParameterLocation.body && wireName === method.bodyParameterName,
      ) ?? null);

/**
 * Whether a type is a map: an object of `additionalProperties` alone.
 *
 * @param type - the type.
 * @returns `true` for a map.
 */
const isMap = (type: TypeReference): boolean =>
  type.kind === TypeReferenceKind.object &&
  type.properties.length === 0 &&
  type.composedModels.length === 0 &&
  type.unmergedTypes.length === 0 &&
  type.additionalProperties !== null;

/**
 * Whether the Python writer writes a body sent whole (task 1324): a keyword argument `body` of the
 * params object, the form H writes (`H resources/workspaces/sessions/peers.py:112-153,201-238`,
 * `types/workspaces/sessions/peer_add_params.py:13-17@9be4f05`).
 *
 * @remarks
 * Written: a map or an array that is not nullable, which the SDK model moved into the params object
 * beside a path or header field (`placeWholeBody`), as both H shapes are. An optional one is the
 * same shape with `| Omit = omit` (UNCONFIRMED: H's are required).
 *
 * Refused, each UNCONFIRMED or shown otherwise:
 * - a positional body (no path or header field beside it): no pinned Python SDK has one;
 * - a nullable map, array or union: no pinned Python SDK sends one whole (a nullable model is not
 *   sent whole: the SDK model spreads its fields, as H does, `H resources/workspaces/workspaces.py:135-183`,
 *   `types/workspace_list_params.py:11-18@9be4f05`);
 * - any other type (a scalar, a union, a declared model): no pinned Python SDK sends one whole.
 *
 * @param parameter - the parameter holding the body sent whole.
 * @returns `true` when the writer writes it.
 */
export const isWrittenWholeBody = (parameter: IParameterModel): boolean => {
  const { type } = parameter;
  const isArrayOrMap = type.kind === TypeReferenceKind.array || isMap(type);
  return !parameter.isPositional && !type.isNullable && isArrayOrMap;
};

/**
 * Finds the keyword argument holding a body sent whole (`isWrittenWholeBody`), the method's one body
 * argument then, and what the call transforms it by: its own annotation for an array, the params
 * type for a map, H's own split (`H resources/workspaces/sessions/peers.py:149,238@9be4f05`; task
 * 1324).
 *
 * @param method - the method.
 * @param keywordArguments - its keyword arguments.
 * @returns the body, or `null` when the method sends none whole as a keyword argument.
 */
export const findWholeBodyArgument = (
  method: IMethodModel,
  keywordArguments: readonly IPythonArgument[],
): IPythonWholeBody | null => {
  const parameter = findWholeBodyParameter(method, method.parameters);
  const argument = keywordArguments.find(({ location }) => location === ParameterLocation.body);
  if (parameter === null || argument === undefined) {
    return null;
  }
  const isArray = parameter.type.kind === TypeReferenceKind.array;
  return { name: argument.name, transformAnnotation: isArray ? argument.annotation : null };
};
