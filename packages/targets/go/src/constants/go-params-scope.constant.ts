import {
  HttpMethod,
  type IMethodModel,
  type IModelDefinition,
  type IParameterModel,
  type IPropertyModel,
  ModelWireUse,
  ParameterLocation,
  RequestEncoding,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import { GoParamsEncoding } from '../enums/go-params-encoding.enum.js';
import type { IGoParamsField } from '../interfaces/i-go-params-field.js';
import type { IGoParamsScope } from '../interfaces/i-go-params-scope.js';
import type { IGoParamsStruct } from '../interfaces/i-go-params-struct.js';
import type { IGoV1ParamsStruct } from '../interfaces/i-go-v1-params-struct.js';
import {
  hasV2BodyFields,
  isBodyFieldParameter,
  isParamsArgumentSent,
  listHeaderFields,
} from './go-written-scope.constant.js';
import { isGoUnknownType } from './go-unknown-type.constant.js';

/**
 * Whether a params field, on either surface, is a query parameter, tagged `query:` whatever its
 * struct's encoding, beside a JSON body too (M18 task 1420).
 *
 * @param field - a params field.
 * @returns whether it is a query parameter.
 */
export const isQueryField = (field: IParameterModel | IPropertyModel | IGoParamsField): boolean =>
  'location' in field && field.location === ParameterLocation.query;

/**
 * What a declared model's params form (H:ingress.go:149@8dd4897), and each inline object's struct in it, is
 * named with at the end.
 */
export const paramFormSuffix = 'Param';

/** How the v2 params forms of a struct are written, for a params form's own fields. */
const paramFormScope: IGoParamsScope = {
  encoding: GoParamsEncoding.json,
  inlineEnumOwner: null,
  isDeclaringInlineEnums: false,
  isInlineObject: false,
  inlineObjectSuffix: paramFormSuffix,
};

/**
 * The scope of a declared model's params form: a JSON body whose inline enums are named
 * `<Model><Field>`. The response struct declares them when responses use the model too; a write-only
 * one is then refused, with every inline type beside it. A model only requests use declares its own
 * (`CacheControlEphemeralTTL`, A:message.go:4040-4051@80df704). An inline object is a struct
 * of its own, `<Model><Field>Param` (`ToolInputSchemaParam`, A:message.go@80df704).
 *
 * @param definition - a declared object model used in requests.
 * @returns the scope.
 */
export function toParamFormScope(definition: IModelDefinition): IGoParamsScope {
  const hasWriteOnlyEnum = definition.properties.some(
    ({ type, isWriteOnly }) => isWriteOnly && type.kind === TypeReferenceKind.enum,
  );
  if (definition.wireUse === ModelWireUse.request) {
    return { ...paramFormScope, inlineEnumOwner: definition.name, isDeclaringInlineEnums: true };
  }
  return hasWriteOnlyEnum
    ? paramFormScope
    : { ...paramFormScope, inlineEnumOwner: definition.name };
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
  const encodedEncoding = hasV2BodyFields(method) ? bodyEncoding : GoParamsEncoding.query;
  return {
    encoding: isParamsArgumentSent(method) ? encodedEncoding : GoParamsEncoding.headers,
    inlineEnumOwner: typeName,
    isDeclaringInlineEnums: true,
    isInlineObject: false,
    inlineObjectSuffix: '',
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
 * JSON body fields (H:instancevolume.go:69-75@8dd4897), header fields
 * (A:betaskillversion.go:334-341@80df704), query fields or a multipart body, or alone on a DELETE
 * (H:instancevolume.go:86-89@8dd4897), a POST or a GET. Alone on a PUT or a PATCH no pin shows one.
 *
 * @remarks
 * The pins show a path field beside JSON body fields only on a POST (H:instancevolume.go:48,
 * instancesnapshot.go:61@8dd4897), and beside header fields only on a GET or a DELETE
 * (A:betaskillversion.go:76, 126@80df704). The other cases are UNCONFIRMED compositions of the
 * pinned path-field rule with the verb's or the struct's own rule:
 * - beside JSON body fields on a PUT, PATCH or DELETE, and beside header fields on a POST (dated
 *   2026-12-05);
 * - alone on a POST (`toParamsArgumentName`);
 * - beside query fields: H's path field in H's query struct, a v1 form CG shows
 *   (`AccountID param.Field[string] \`path:"account_id"\`` beside `query:` fields,
 *   CG:r2/bucketobject.go:377-395@08b721e2); the struct sends its `URLQuery`, and the argument is
 *   `params` (dated 2026-12-24, M18 task 1424, UNCONFIRMED, U-40);
 * - beside a multipart body: H's path field in H's multipart struct (H:build.go:245-295@8dd4897),
 *   which `apiform` skips through its `json:"-"`; the argument is `params` (dated 2026-12-24, M18
 *   task 1424, UNCONFIRMED, U-41);
 * - alone on a GET: H's DELETE rule, `nil` sent in the struct's place, with the argument named
 *   `query` as a GET's header fields alone are (A:betafile.go:90@80df704) (dated 2026-12-24, M18
 *   task 1424, UNCONFIRMED, U-42).
 * No pin contradicts any. Beside query fields and a raw body (a positional body, the whole body as
 * one argument, `findRawBody`) no pin shows a path field, so it is refused (dated 2026-12-24, M18
 * task 1424 review, I2).
 *
 * @param method - a written method.
 * @param scope - its params struct's scope.
 * @returns whether its path fields are written.
 */
export function isWrittenPathFieldScope(method: IMethodModel, scope: IGoParamsScope): boolean {
  if (scope.encoding === GoParamsEncoding.query) {
    return !method.parameters.some(
      ({ location, isPositional }) => location === ParameterLocation.body && isPositional,
    );
  }
  if (scope.encoding !== GoParamsEncoding.headers) {
    return true;
  }
  return (
    listHeaderFields(method).length > 0 ||
    method.httpMethod === HttpMethod.delete ||
    method.httpMethod === HttpMethod.post ||
    method.httpMethod === HttpMethod.get
  );
}

/**
 * Whether a method parameter is a field of its params struct: a header field, a JSON or multipart
 * body field, or a query field of a query struct (moved out of `ParamTypeService` in task 639) or of
 * a JSON body's struct (`hasQueryBesideBody`, M18 task 1420). A query field beside a multipart body
 * is no field: no pin shows one.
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
    return scope.encoding === GoParamsEncoding.query || scope.encoding === GoParamsEncoding.json;
  }
  const isWrittenEncoding =
    method.requestEncoding === RequestEncoding.json ||
    method.requestEncoding === RequestEncoding.multipart;
  return isBodyFieldParameter(method, parameter) && isWrittenEncoding;
};

/**
 * Whether v2 writes a list field in a params struct's encoding: in a JSON body, or in the query
 * string when its items are no declared model, no map and no unknown value (no pin shows `any` or a
 * list of maps in a query), as v1's `[]string` query field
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
    items.kind !== TypeReferenceKind.object &&
    !isGoUnknownType(items));

/**
 * Whether v2 writes a map field in a params struct's encoding: in a JSON body, or in the query
 * string when its values are no unknown value, map or enum (no pin shows one in a query; H's query map
 * is `map[string]string`, H:build.go:299@8dd4897).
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
  (encoding === GoParamsEncoding.query &&
    values?.kind !== TypeReferenceKind.object &&
    values?.kind !== TypeReferenceKind.enum &&
    !isGoUnknownType(values));

/**
 * Whether v2 refuses a params field for being nullable: anything nullable but a list, a map or an
 * inline enum in a JSON body. A list or a map is the plain slice or map set to null with
 * `param.NullSlice` / `param.NullMap` (H:packages/param/null.go:5-19@0.21.0), UNCONFIRMED: no pin pairs
 * a nullable spec list or map with its params field (M18 task 1422, ruling R37). An enum is written as
 * one that is not nullable, UNCONFIRMED for the same reason: its Go type is a string type, which holds
 * no null, so null is sent through the struct's `SetExtraFields`. Null is sent in a JSON body only: `URLQuery`
 * writes no null, so a nullable list or map in the query string stays refused (the `parameter`
 * row; ruling R49). A nullable primitive is `param.Opt[T]`, typed before this check
 * (`ParamTypeService.toParamsFieldType`).
 *
 * @param type - the field's type.
 * @param mapValues - its map values (`GoTypeService.findMapValues`), or `null` when it is no map.
 * @param encoding - the field's encoding (`toFieldEncoding`).
 * @returns whether the field is refused for being nullable.
 */
export const isUnwrittenV2Nullable = (
  type: TypeReference,
  mapValues: TypeReference | null,
  encoding: GoParamsEncoding,
): boolean => {
  const isWrittenInJson =
    encoding === GoParamsEncoding.json &&
    (type.kind === TypeReferenceKind.array ||
      type.kind === TypeReferenceKind.enum ||
      mapValues !== null);
  return type.isNullable && !isWrittenInJson;
};

/**
 * Whether a params struct, on either surface, holds query fields beside its JSON body (M18 task
 * 1420): its fields keep their query tags, and it declares `URLQuery` after its JSON methods, as
 * openai-go's `ItemNewParams` (OG:conversations/item.go:828-852@a157b3db, sent by POST at :52);
 * on v1 that is v2's form in v1's types, UNCONFIRMED, U-39. The field order is the struct's own rule
 * (`orderParamsFields`); the pin's one required body field before its optional query field agrees
 * with it; an optional body field before a required query field is UNCONFIRMED, U-38. A multipart body never holds query fields: they are refused beside it
 * (`queryBesideBody`).
 *
 * @param struct - the struct's encoding and fields.
 * @returns whether it holds query fields beside a JSON body.
 */
export const hasQueryBesideBody = ({
  encoding,
  fields,
}:
  | Pick<IGoParamsStruct, 'encoding' | 'fields'>
  | Pick<IGoV1ParamsStruct, 'encoding' | 'fields'>): boolean =>
  encoding === GoParamsEncoding.json && fields.some(isQueryField);

/**
 * The encoding a v2 params field is typed and tagged in: a query field's is the query string's,
 * beside a JSON body too (`hasQueryBesideBody`, M18 task 1420); any other field's is its struct's.
 *
 * @param location - the field's location.
 * @param encoding - its struct's encoding.
 * @returns the field's encoding.
 */
export const toFieldEncoding = (
  location: ParameterLocation,
  encoding: GoParamsEncoding,
): GoParamsEncoding => (location === ParameterLocation.query ? GoParamsEncoding.query : encoding);
