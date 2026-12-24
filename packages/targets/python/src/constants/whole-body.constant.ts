import {
  type IMethodModel,
  type IParameterModel,
  ParameterLocation,
  RequestEncoding,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import type { IPythonArgument } from '../interfaces/i-python-argument.js';
import type { IPythonWholeBody } from '../interfaces/i-python-whole-body.js';

/** The bodies sent raw, as `content=`, by the encoding that reads them. */
export const rawEncodings: ReadonlySet<RequestEncoding> = new Set([
  RequestEncoding.binary,
  RequestEncoding.text,
  RequestEncoding.ndjson,
]);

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
 * - a positional JSON body (no path or header field beside it): no pinned Python SDK has one (a raw
 *   positional body is the upload writer's, `isRawUploadBody`);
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
 * Whether a body sent whole is a raw upload (M18 task 1433): a positional body that is neither JSON
 * nor multipart, which `UploadBodyService` sends as `content=` beside any query parameters, so the
 * params object holds the query fields alone (Petstore `pets.upload_image`, an octet-stream body
 * beside `additionalMetadata`). No pinned Python SDK sends a raw `content=` body; the raw form
 * already written is composed with O's query form (`O resources/arrival_and_departure.py:78-97@b90fe1f`;
 * UNCONFIRMED, U-52).
 *
 * @param method - the method, whose request encoding is read.
 * @param parameter - the parameter holding its body sent whole.
 * @returns `true` for such a body.
 */
export const isRawUploadBody = (method: IMethodModel, parameter: IParameterModel): boolean =>
  parameter.isPositional &&
  method.requestEncoding !== null &&
  rawEncodings.has(method.requestEncoding);

/**
 * Whether a method keeps a JSON body positional: a body sent whole no rule writes, as no pinned
 * Python SDK has one (`isWrittenWholeBody`), so the method is refused rather than written without
 * its body (task 1433). A raw positional body is the upload writer's (`isRawUploadBody`), and an
 * array one is a keyword argument by then (`isKeywordArrayBody`, task 1435).
 *
 * @param method - the method, whose request encoding is read.
 * @param parameters - its parameters as written.
 * @returns `true` for such a body.
 */
export const hasPositionalJsonBody = (
  method: IMethodModel,
  parameters: readonly IParameterModel[],
): boolean =>
  method.requestEncoding === RequestEncoding.json &&
  parameters.some(
    ({ isPositional, location }) => isPositional && location === ParameterLocation.body,
  );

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

/**
 * Whether a JSON array body sent whole that the SDK model keeps positional (no path or header field
 * beside it, ruling T40-c) is written as a keyword argument (M18 task 1435, ruling R54): the form H
 * writes for a body sent whole (`H resources/workspaces/sessions/peers.py:112-153@9be4f05`, task
 * 1324) without a params module, transformed by its own annotation. No pinned Python SDK has such a
 * method (UNCONFIRMED, U-53). A nullable array, a map and any other type stay positional and refused
 * (`hasPositionalJsonBody`).
 *
 * @param method - the method, whose request encoding and body name are read.
 * @param parameter - one of its parameters.
 * @returns `true` for such a body.
 */
export const isKeywordArrayBody = (method: IMethodModel, parameter: IParameterModel): boolean =>
  parameter.isPositional &&
  parameter.location === ParameterLocation.body &&
  parameter.wireName === method.bodyParameterName &&
  method.requestEncoding === RequestEncoding.json &&
  parameter.type.kind === TypeReferenceKind.array &&
  !parameter.type.isNullable;

/**
 * Whether a method's keyword arguments send anything through a params type: any but a keyword path
 * parameter and an array body sent whole, which is transformed by its own annotation (task 1435).
 *
 * @param method - the method.
 * @param keywordArguments - its keyword arguments.
 * @returns `true` when a params type must carry one.
 */
export const sendsParamsFields = (
  method: IMethodModel,
  keywordArguments: readonly IPythonArgument[],
): boolean => {
  const wholeBody = findWholeBodyArgument(method, keywordArguments);
  const arrayBodyName =
    wholeBody !== null && wholeBody.transformAnnotation !== null ? wholeBody.name : null;
  return keywordArguments.some(
    ({ location, name }) => location !== ParameterLocation.path && name !== arrayBodyName,
  );
};
