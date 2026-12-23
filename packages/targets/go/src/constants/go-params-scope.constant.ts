import {
  HttpMethod,
  type IMethodModel,
  type IModelDefinition,
  type IParameterModel,
  ModelWireUse,
  ParameterLocation,
  RequestEncoding,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import { GoParamsEncoding } from '../enums/go-params-encoding.enum.js';
import type { IGoParamsScope } from '../interfaces/i-go-params-scope.js';
import {
  isBodyFieldParameter,
  listEncodedFields,
  listHeaderFields,
  listV2BodyFields,
} from './go-written-scope.constant.js';
import { isGoUnknownType } from './go-unknown-type.constant.js';

/** How the v2 params forms of a struct are written, for a params form's own fields. */
const paramFormScope: IGoParamsScope = {
  encoding: GoParamsEncoding.json,
  inlineEnumOwner: null,
  isDeclaringInlineEnums: false,
  isInlineObject: false,
};

/**
 * The scope of a declared model's params form: a JSON body whose inline enums are the response
 * struct's, `<Model><Field>`, when responses use the model too and declare every such enum (no
 * write-only one), and refused otherwise (no pin shows a request-only model's inline enum on v2).
 *
 * @param definition - a declared object model used in requests.
 * @returns the scope.
 */
export function toParamFormScope(definition: IModelDefinition): IGoParamsScope {
  const hasWriteOnlyEnum = definition.properties.some(
    ({ type, isWriteOnly }) => isWriteOnly && type.kind === TypeReferenceKind.enum,
  );
  return definition.wireUse === ModelWireUse.both && !hasWriteOnlyEnum
    ? { ...paramFormScope, inlineEnumOwner: definition.name }
    : paramFormScope;
}

/**
 * The scope of a method's params struct: a multipart or JSON body when it has body fields, else
 * the query string when it has query fields, else header fields alone; its inline enums are its
 * own, `<Params><Field>` (H:instance.go:1460, 1571@8dd4897).
 *
 * @param method - a written method.
 * @param typeName - its params type's name.
 * @returns the scope.
 */
export function toMethodScope(method: IMethodModel, typeName: string): IGoParamsScope {
  const isMultipart = method.requestEncoding === RequestEncoding.multipart;
  const bodyEncoding = isMultipart ? GoParamsEncoding.multipart : GoParamsEncoding.json;
  const encodedEncoding =
    listV2BodyFields(method).length > 0 ? bodyEncoding : GoParamsEncoding.query;
  return {
    encoding: listEncodedFields(method).length > 0 ? encodedEncoding : GoParamsEncoding.headers,
    inlineEnumOwner: typeName,
    isDeclaringInlineEnums: true,
    isInlineObject: false,
  };
}

/**
 * Whether a field's Go type is a bare primitive, which alone has no `omitzero`: in all 30 of H's
 * required params fields outside the path, the 22 bare primitives have none and the 8 others have it
 * (`Kind SnapshotKind \`json:"kind,omitzero" api:"required"\``, H:instancesnapshot.go:70@8dd4897).
 *
 * @param goType - the field's Go type.
 * @returns whether it is a bare primitive.
 */
export function isBarePrimitive(goType: string): boolean {
  return ['string', 'int64', 'float64', 'bool'].includes(goType);
}

/**
 * Whether v2 writes a method's path fields (`listPathFields`) in its params struct's scope: beside
 * JSON body fields (H:instancevolume.go:69-75@8dd4897) or header fields
 * (A:betaskillversion.go:334-341@80df704), or alone on a DELETE (H:instancevolume.go:86-89@8dd4897)
 * or a POST (UNCONFIRMED, `toParamsArgumentName`). Beside query or multipart fields, or alone on
 * another verb, no pin shows one.
 *
 * @remarks
 * The pins show a path field beside JSON body fields only on a POST (H:instancevolume.go:48,
 * instancesnapshot.go:61@8dd4897), and beside header fields only on a GET or a DELETE
 * (A:betaskillversion.go:76, 126@80df704). Two cases are UNCONFIRMED compositions of the pinned
 * path-field rule with the verb's own body or header rule (dated 2026-12-05):
 * - beside JSON body fields on a PUT, PATCH or DELETE;
 * - beside header fields on a POST.
 * No pin contradicts either.
 *
 * @param method - a written method.
 * @param scope - its params struct's scope.
 * @returns whether its path fields are written.
 */
export function isWrittenPathFieldScope(method: IMethodModel, scope: IGoParamsScope): boolean {
  if (scope.encoding === GoParamsEncoding.json) {
    return true;
  }
  if (scope.encoding !== GoParamsEncoding.headers) {
    return false;
  }
  return (
    listHeaderFields(method).length > 0 ||
    method.httpMethod === HttpMethod.delete ||
    method.httpMethod === HttpMethod.post
  );
}

/**
 * Describes why v2 refuses a method's path field, for the shape finder: what it stands beside, or
 * that it stands alone on its verb.
 *
 * @param method - a written method.
 * @param scope - its params struct's scope.
 * @returns the reason, for example `beside query fields`.
 */
export function describePathFieldScope(method: IMethodModel, scope: IGoParamsScope): string {
  if (scope.encoding === GoParamsEncoding.query) {
    return 'beside query fields';
  }
  return scope.encoding === GoParamsEncoding.multipart
    ? 'beside a multipart body'
    : `alone on the ${method.httpMethod} verb`;
}

/**
 * Whether a method parameter is a field of its params struct: a header field, a JSON or multipart
 * body field, or a query field of a query struct (moved out of `ParamTypeService` in task 639,
 * unchanged).
 *
 * @param parameter - a method parameter.
 * @param method - its method.
 * @param scope - the params struct's scope.
 * @returns whether the struct holds it.
 */
export const isFieldOfScope = (
  parameter: IParameterModel,
  method: IMethodModel,
  scope: IGoParamsScope,
): boolean => {
  if (parameter.location === ParameterLocation.header) {
    return true;
  }
  if (parameter.location === ParameterLocation.query) {
    return scope.encoding === GoParamsEncoding.query;
  }
  const isWrittenEncoding =
    method.requestEncoding === RequestEncoding.json ||
    method.requestEncoding === RequestEncoding.multipart;
  return isBodyFieldParameter(method, parameter) && isWrittenEncoding;
};

/**
 * Whether v2 writes a list field in a params struct's encoding: in a JSON body, or in the query
 * string when its items are no declared model and no unknown value (no pin shows `any` in a
 * query), as v1's `[]string` query field
 * (L:externalbankaccount.go:1623@008aeaf) in v2's form, UNCONFIRMED: no v2 pin shows a query list
 * (M18 task 1338, design 2 §8.10).
 *
 * @param items - the list's item type.
 * @param encoding - the params struct's encoding.
 * @returns whether the list is written, when `toListType` writes its items.
 */
export const isWrittenListEncoding = (items: TypeReference, encoding: GoParamsEncoding): boolean =>
  encoding === GoParamsEncoding.json ||
  (encoding === GoParamsEncoding.query &&
    items.kind !== TypeReferenceKind.model &&
    !isGoUnknownType(items));

/**
 * Whether v2 writes a map field in a params struct's encoding: in a JSON body, or in the query
 * string when its values are no unknown value (no pin shows `any` in a query; H's query map is
 * `map[string]string`, H:build.go:299@8dd4897).
 *
 * @param values - the map's value type (`GoTypeService.findMapValues`), or `null` for no map.
 * @param encoding - the params struct's encoding.
 * @returns whether the map is written, when `GoTypeService.toMapType` writes its values.
 */
export const isWrittenMapEncoding = (
  values: TypeReference | null,
  encoding: GoParamsEncoding,
): boolean =>
  encoding === GoParamsEncoding.json ||
  (encoding === GoParamsEncoding.query && !isGoUnknownType(values));

/**
 * Whether v2 refuses a params field for being nullable: anything nullable but a list or a map,
 * which is the plain slice or map set to null with `param.NullSlice` / `param.NullMap`
 * (H:packages/param/null.go:5-19@0.21.0), UNCONFIRMED: no pin pairs a nullable spec list or map
 * with its params field (M18 task 1422, ruling R37). A nullable primitive is `param.Opt[T]`, typed
 * before this check (`ParamTypeService.toParamsFieldType`).
 *
 * @param type - the field's type.
 * @param mapValues - its map values (`GoTypeService.findMapValues`), or `null` when it is no map.
 * @returns whether the field is refused for being nullable.
 */
export const isUnwrittenV2Nullable = (
  type: TypeReference,
  mapValues: TypeReference | null,
): boolean => type.isNullable && type.kind !== TypeReferenceKind.array && mapValues === null;
