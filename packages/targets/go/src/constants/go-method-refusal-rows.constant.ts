import { type IParameterModel, ParameterLocation } from '@stainlex/sdk-model';
import { type IShapeRefusal, type IUnwritableShapeRow, ShapeEvidence } from '@stainlex/writer-kit';

import { toGoRefusalRow } from './go-client-refusal-rows.constant.js';
import { goPhase3Owner } from './go-written-scope.constant.js';

/**
 * The Go refusal registry's rows for a method (its verb, pagination, content and parameters) and
 * for a declared model (its placement and what its surface writes of it), task 1312, design v1
 * §6.2. A shape's description keeps the parameter, property or page it names beside the row.
 *
 * @remarks
 * Task 1310's evidence table (`reference-sdks-v3.md`) shows a v2 offset page (U-3). Task 1336 writes
 * the offset page with a total on both surfaces, so the pagination rows no longer cover it; an
 * offset page in another form (no total, a start field) stays under `paginationScheme` on v2 and
 * `v1PaginationScheme` on v1. The integer path parameter (U-2) is written since task 1330; a
 * positional path parameter of any other type is refused by its own row, `pathParameter`. Since
 * M18 task 1420, `queryBesideBody` covers a query parameter beside a multipart body only: beside a
 * JSON body it is written (OG:conversations/item.go:828-852@a157b3db). Since
 * M18 task 1424, `pathField` covers a v2 path field alone on a PUT or a PATCH, or beside a raw body
 * and query fields, only (`isWrittenPathFieldScope`). Since M18 task 1379, `pageVerb` no longer
 * covers a query-paged POST whose body is JSON or empty (MG:v1contractproduct.go:86-101@92cc7230;
 * v1 UNCONFIRMED, `isWrittenPageVerb`).
 */
export const goMethodRefusalRows = {
  httpVerb: toGoRefusalRow(
    'an HTTP verb',
    'this HTTP method is not supported',
    ShapeEvidence.unsurveyed,
  ),
  paginationScheme: toGoRefusalRow(
    'a pagination scheme that is not configured, or one the writer does not write',
    'this pagination scheme is not supported',
    ShapeEvidence.unsurveyed,
  ),
  v1PaginationScheme: toGoRefusalRow(
    'a page in a form no pinned v1 Go SDK shows whole',
    'this pagination scheme is not supported with the v1 Go surface',
    ShapeEvidence.unseen,
    goPhase3Owner,
  ),
  pageItem: toGoRefusalRow(
    'pagination of an item that is not a declared object model',
    'pagination of items that are not object models is not supported',
    ShapeEvidence.unsurveyed,
  ),
  pageVerb: toGoRefusalRow(
    'pagination on a verb other than GET or a POST with a JSON or no body, ' +
      'or a body cursor on a verb with no body',
    'pagination on this HTTP method is not supported',
    ShapeEvidence.unsurveyed,
  ),
  /**
   * Since M18 task 1421 an unknown value is written (`toGoUnknownType`), so a response
   * of one is no longer refused: a whole untyped `{}` response is `res *any` / `res *interface{}`,
   * UNCONFIRMED (ruling R37, 2026-12-24: no pin returns one; by analogy with the pinned unknown
   * field).
   */
  response: toGoRefusalRow(
    'its response',
    'its response type is not supported',
    ShapeEvidence.unsurveyed,
  ),
  /**
   * A body sent whole that is neither a written raw body nor a list or map sent whole
   * (`findWholeBody`). Since M18 task 1425 a list or map body with no `body_param_name` is written
   * as a `Body` field, UNCONFIRMED (ruling R37): no Go pin sends a map body whole or names an
   * unnamed body `Body`.
   */
  namedWholeBody: toGoRefusalRow(
    'a named whole body',
    'request bodies sent whole are not supported',
    ShapeEvidence.unsurveyed,
  ),
  /**
   * A JSON body composed of declared models is written, each model embedded
   * (`GoComposedBodyService`, M8 task 735); this row holds the cases Go cannot send whole.
   */
  bodyComposition: toGoRefusalRow(
    'a body composed with allOf that a Go params struct cannot send whole',
    'a request body composed with allOf is not supported when two parts declare one field differently, two models share a field, a field takes the name of a composed model type, a composed model is not an object, or the body is not JSON',
    ShapeEvidence.unseen,
  ),
  jsonMultipartParts: toGoRefusalRow(
    'JSON-encoded multipart parts',
    'multipart parts sent as JSON are not supported',
    ShapeEvidence.unsurveyed,
  ),
  /**
   * Since M18 task 1421 a JSON body field of unknown values (`any`, `map[string]any` and,
   * UNCONFIRMED, `[]any` on v2; `param.Field[interface{}]` and its map and list on v1) is written;
   * one in the query string or a multipart body stays refused here (no pin shows one). Since M18
   * task 1422 a nullable list or map in v2 params, a map of a params form and a `time.Time` in the
   * query string are written (UNCONFIRMED compositions, ruling R37), so they no longer reach this
   * row or `paramForm`.
   */
  parameter: toGoRefusalRow(
    'a parameter the surface does not write',
    'parameters of this type or location are not supported',
    ShapeEvidence.unsurveyed,
  ),
  pathParameter: toGoRefusalRow(
    'a positional path parameter that is not a string, an integer or a number',
    'path parameters of this type are not supported',
    ShapeEvidence.unseen,
  ),
  enumListParameter: toGoRefusalRow(
    'a list of a declared closed enum, or of an open enum in a JSON body',
    'lists of this enum are not supported here',
    ShapeEvidence.unseen,
  ),
  pathField: toGoRefusalRow(
    'a path parameter that is not positional, alone on a PUT or a PATCH or beside a raw body and query parameters, which no pin shows',
    'a non-positional path parameter in this position is not supported',
    ShapeEvidence.unseen,
  ),
  queryBesideBody: toGoRefusalRow(
    'a query parameter beside a multipart body, which no pin shows',
    'query parameters beside a multipart request body are not supported',
    ShapeEvidence.unseen,
  ),
  headerParameter: toGoRefusalRow(
    'a header parameter in a form no pin shows',
    'header parameters of this kind are not supported',
    ShapeEvidence.unseen,
  ),
  modelPlacement: toGoRefusalRow(
    'a model declared where the Go package layout cannot place it',
    'a model shared this way between resources is not supported',
    ShapeEvidence.unsurveyed,
  ),
  modelKind: toGoRefusalRow(
    'not a plain object, a string enum, an open enum or a discriminated union of object models used only in responses',
    'models of this kind are not supported',
    ShapeEvidence.unsurveyed,
  ),
  v1ModelKind: toGoRefusalRow(
    'not a plain object, a string enum or a union of primitives and models',
    'models of this kind are not supported with the v1 Go surface',
    ShapeEvidence.unsurveyed,
  ),
  v1Enum: toGoRefusalRow(
    'an enum v1 does not write: not a string enum, renamed or nominal, or a value with no observed Go name',
    'enums of this kind are not supported with the v1 Go surface',
    ShapeEvidence.unseen,
  ),
  /**
   * Since M18 task 1421 a property of unknown values, plainly, as a map's values or as a list's
   * items, is written (`any` on v2, `interface{}` on v1) and no longer refused here. Since M18
   * task 1423 a nullable inline object (v2) and a map of inline objects, nullable or not (both
   * surfaces, UNCONFIRMED, ruling R37), are written too.
   */
  property: toGoRefusalRow(
    'a property of a type the surface does not write',
    'properties of this type are not supported',
    ShapeEvidence.unsurveyed,
  ),
  paramForm: toGoRefusalRow(
    'its params form',
    'this model cannot be used in a request yet',
    ShapeEvidence.unseen,
  ),
  paramsOnlyEnum: toGoRefusalRow(
    'an inline enum only its params form declares',
    'a request-only inline enum on a model used in responses too is not supported',
    ShapeEvidence.unseen,
  ),
  reOwnedType: toGoRefusalRow(
    'a nominal enum or constant, or a string value with no observed Go name',
    'nominal enums and enum values with no Go name are not supported',
    ShapeEvidence.unseen,
    goPhase3Owner,
  ),
};

/**
 * A row re-owned to phase 3 (design §5): its phrase and reason kept, its owner phase 3, for a
 * refusal whose subject's type is, or holds inline, a nominal enum or constant, or a string value
 * no Go name is observed for (`GoModelShapeFinder.resolveTypeRow`).
 *
 * @param row - the row a refusal is built from otherwise.
 * @returns the re-owned row.
 */
const toReOwnedRow = (row: IUnwritableShapeRow): IUnwritableShapeRow => ({
  ...row,
  owner: goPhase3Owner,
  evidence: ShapeEvidence.unseen,
});

/**
 * The phase 3 twins of the rows a re-owned refusal names its subject alone through: a parameter,
 * a property, or the model's own kind (`GoModelShapeFinder`'s remarks).
 */
export const goReOwnedRefusalRows = {
  parameter: toReOwnedRow(goMethodRefusalRows.parameter),
  property: toReOwnedRow(goMethodRefusalRows.property),
  modelKind: toReOwnedRow(goMethodRefusalRows.modelKind),
  v1ModelKind: toReOwnedRow(goMethodRefusalRows.v1ModelKind),
  v1Enum: toReOwnedRow(goMethodRefusalRows.v1Enum),
};

/** Each re-ownable row's phase 3 twin, by the row. */
export const reOwnedRowByRow: ReadonlyMap<IUnwritableShapeRow, IUnwritableShapeRow> = new Map([
  [goMethodRefusalRows.parameter, goReOwnedRefusalRows.parameter],
  [goMethodRefusalRows.property, goReOwnedRefusalRows.property],
  [goMethodRefusalRows.modelKind, goReOwnedRefusalRows.modelKind],
  [goMethodRefusalRows.v1ModelKind, goReOwnedRefusalRows.v1ModelKind],
  [goMethodRefusalRows.v1Enum, goReOwnedRefusalRows.v1Enum],
]);

/**
 * A model property's refusal: of a type the surface does not write, named in the user's message.
 *
 * @param wireName - the property's wire name.
 * @returns the refusal, described `property <wire name>`.
 */
export const toPropertyRefusal = (wireName: string): IShapeRefusal => ({
  row: goMethodRefusalRows.property,
  reason: `property ${wireName}`,
  userDetail: wireName,
});

/**
 * The row a parameter is refused by: a positional path parameter's `pathParameter` (its type is one
 * no surface writes, task 1330), a header's `headerParameter` (a form no pin shows, task 1331), any
 * other's `parameter`.
 *
 * @param location - the parameter's location.
 * @param isPositional - whether it is a positional argument.
 * @returns the row.
 */
const toParameterRow = (
  location: ParameterLocation,
  isPositional: boolean,
): IUnwritableShapeRow => {
  if (location === ParameterLocation.header) {
    return goMethodRefusalRows.headerParameter;
  }
  return location === ParameterLocation.path && isPositional
    ? goMethodRefusalRows.pathParameter
    : goMethodRefusalRows.parameter;
};

/**
 * A parameter's refusal by its location and wire name, through its row (`toParameterRow`).
 *
 * @param parameter - the refused parameter.
 * @returns the refusal, described `<location> parameter <wire name>`.
 */
export const toParameterRefusal = ({
  location,
  wireName,
  isPositional,
}: IParameterModel): IShapeRefusal => ({
  row: toParameterRow(location, isPositional),
  reason: `${location} parameter ${wireName}`,
  userDetail: wireName,
});
