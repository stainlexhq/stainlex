import {
  ArrayFormat,
  type IParameterModel,
  type IPropertyModel,
  type IQuerySettingsModel,
  NestedFormat,
} from '@stainlex/sdk-model';

import { GoParamsEncoding } from '../enums/go-params-encoding.enum.js';
import type { IGoParamsStruct } from '../interfaces/i-go-params-struct.js';
import type { IGoV1ParamsStruct } from '../interfaces/i-go-v1-params-struct.js';
import { isHeaderField, isQueryField } from './go-field-order.constant.js';
import { hasQueryBesideBody } from './go-params-scope.constant.js';
import { toGoStringLiteral } from './go-string-literal.constant.js';

/** What the embedded `paramObj` promotes onto every params struct (`param.APIObject`'s methods). */
export const promotedMethodNames: readonly string[] = [
  'ExtraFields',
  'Overrides',
  'SetExtraFields',
];

/** The methods a params struct declares, by its encoding; header fields alone take none. */
export const encodingMethodNames: Readonly<Record<GoParamsEncoding, readonly string[]>> = {
  [GoParamsEncoding.json]: ['MarshalJSON', 'UnmarshalJSON'],
  [GoParamsEncoding.query]: ['URLQuery'],
  [GoParamsEncoding.multipart]: ['MarshalMultipart'],
  [GoParamsEncoding.headers]: [],
};

/**
 * A v2 JSON params struct's shadow `MarshalJSON` and `UnmarshalJSON` (H:volume.go:163-169@8dd4897).
 *
 * @param typeName - the struct's type name.
 * @returns the methods' lines.
 */
export const toJsonMarshalMethodLines = (typeName: string): string[] => [
  `func (r ${typeName}) MarshalJSON() (data []byte, err error) {`,
  `\ttype shadow ${typeName}`,
  '\treturn param.MarshalObject(r, (*shadow)(&r))',
  '}',
  `func (r *${typeName}) UnmarshalJSON(data []byte) error {`,
  '\treturn apijson.UnmarshalRoot(data, r)',
  '}',
];

/**
 * A v2 params struct's `MarshalJSON` and `UnmarshalJSON` when it holds its body whole
 * (`findWholeBodyModelName`): the field is marshalled as the body itself
 * (H:instance.go:1786-1791@8dd4897).
 *
 * @param typeName - the struct's type name.
 * @param fieldName - the Go name of the field that holds the body.
 * @returns the methods' lines.
 */
export const toWholeBodyMarshalMethodLines = (typeName: string, fieldName: string): string[] => [
  `func (r ${typeName}) MarshalJSON() (data []byte, err error) {`,
  `	return shimjson.Marshal(r.${fieldName})`,
  '}',
  `func (r *${typeName}) UnmarshalJSON(data []byte) error {`,
  '	return apijson.UnmarshalRoot(data, r)',
  '}',
];

/**
 * A v1 JSON params struct's `MarshalJSON`: the struct itself through `apijson.MarshalRoot`
 * (L:card.go@008aeaf), or the one field that holds a list sent whole (`findWholeBody`), marshalled
 * as the body (WG:user.go:181-183@21c4647e; M18 task 1334).
 *
 * @param typeName - the struct's type name.
 * @param wholeBodyFieldName - the Go name of the field that holds the body whole, or `null`.
 * @returns the method's source.
 */
export const toV1MarshalJsonMethod = (
  typeName: string,
  wholeBodyFieldName: string | null,
): string =>
  `func (r ${typeName}) MarshalJSON() (data []byte, err error) {\n\treturn apijson.MarshalRoot(r${wholeBodyFieldName === null ? '' : `.${wholeBodyFieldName}`})\n}`;

/** A v1 params field's type, `param.Field[T]`, around its value type `T`. */
const v1ParamsFieldPattern = /^param\.Field\[(.+)\]$/;

/**
 * The type and tag of a v1 params field (moved out of `V1StructService` in M18 task 1334).
 *
 * @remarks
 * - A field is its `param.Field[T]`, tagged by its encoding, `header:` for a header
 *   (L:card.go:1197, 1203, 1303, 1324@008aeaf; O:arrivalanddeparture.go:757@f279718), `query:` for
 *   a query field beside a JSON body too (M18 task 1420, UNCONFIRMED: L's query tag composed with
 *   L's JSON struct; no v1 pin has both), then
 *   `api:"required"` when required, then its `format` tag.
 * - The field that holds a list sent whole (`IGoV1ParamsStruct.wholeBody`) is the bare list, not a
 *   `param.Field`, tagged `json:"<name>,required"` whether the body is required or not
 *   (`Items []UserParam \`json:"items,required"\``, WG:user.go:177-178@21c4647e).
 *
 * @param field - the field.
 * @param goType - its params type (`V1TypeService.toParamsFieldType`).
 * @param struct - the struct that holds it.
 * @param formatTag - its `format` tag (`V1TypeService.toFormatTag`), or `''`.
 * @returns the Go type and the tag's content, unquoted.
 */
export const toV1ParamsFieldParts = (
  field: IParameterModel | IPropertyModel,
  goType: string,
  struct: IGoV1ParamsStruct,
  formatTag: string,
): [string, string] => {
  const { wireName, isRequired } = field;
  if (field === struct.wholeBody) {
    return [goType.replace(v1ParamsFieldPattern, '$1'), `json:"${wireName},required"`];
  }
  let key: string = struct.encoding;
  if (isHeaderField(field)) {
    key = 'header';
  } else if (isQueryField(field)) {
    key = GoParamsEncoding.query;
  }
  const apiTag = isRequired ? ' api:"required"' : '';
  return [goType, `${key}:${toGoStringLiteral(wireName)}${apiTag}${formatTag}`];
};

/** The `apiquery` constant of each `query_settings.array_format` (H:volume.go:179-182@8dd4897). */
export const arrayQueryFormats: Readonly<Record<ArrayFormat, string>> = {
  [ArrayFormat.comma]: 'ArrayQueryFormatComma',
  [ArrayFormat.repeat]: 'ArrayQueryFormatRepeat',
  [ArrayFormat.indices]: 'ArrayQueryFormatIndices',
  [ArrayFormat.brackets]: 'ArrayQueryFormatBrackets',
};

/** The `apiquery` constant of each `query_settings.nested_format` (H:volume.go:179-182@8dd4897). */
export const nestedQueryFormats: Readonly<Record<NestedFormat, string>> = {
  [NestedFormat.brackets]: 'NestedQueryFormatBrackets',
  [NestedFormat.dots]: 'NestedQueryFormatDots',
};

/**
 * A v1 query params struct's `URLQuery`, which returns no error on v1, with the SDK's query
 * settings (O:arrivalanddeparture.go:764-771@f279718; moved out of `V1StructService` in M18 task
 * 1334, unchanged).
 *
 * @param typeName - the struct's type name.
 * @param querySettings - the SDK's `query_settings`.
 * @returns the method's lines, below its doc comment.
 */
export const toV1UrlQueryMethodLines = (
  typeName: string,
  { arrayFormat, nestedFormat }: IQuerySettingsModel,
): string[] => [
  `func (r ${typeName}) URLQuery() (v url.Values) {`,
  '\treturn apiquery.MarshalWithSettings(r, apiquery.QuerySettings{',
  `\t\tArrayFormat:  apiquery.${arrayQueryFormats[arrayFormat]},`,
  `\t\tNestedFormat: apiquery.${nestedQueryFormats[nestedFormat]},`,
  '\t})',
  '}',
];

/**
 * A v1 params struct's `MarshalMultipart()` beside a raw body (`IGoV1ParamsStruct.isBesideRawBody`):
 * CG's, which writes no extra fields, as a v1 struct has none
 * (CG:zero_trust/dlpdatasetupload.go:311-324@08b721e2; M18 task 1335).
 *
 * @param typeName - the struct's type name.
 * @returns the method's lines.
 */
export const toV1MultipartMethodLines = (typeName: string): string[] => [
  `func (r ${typeName}) MarshalMultipart() (data []byte, contentType string, err error) {`,
  '	buf := bytes.NewBuffer(nil)',
  '	writer := multipart.NewWriter(buf)',
  '	err = apiform.MarshalRoot(r, writer)',
  '	if err != nil {',
  '		writer.Close()',
  '		return nil, "", err',
  '	}',
  '	err = writer.Close()',
  '	if err != nil {',
  '		return nil, "", err',
  '	}',
  '	return buf.Bytes(), writer.FormDataContentType(), nil',
  '}',
];

/**
 * The body of a v2 multipart params struct's `MarshalMultipart()`, after its signature line
 * (H:build.go:279-295@8dd4897).
 */
export const multipartMarshalBodyLines: readonly string[] = [
  '\tbuf := bytes.NewBuffer(nil)',
  '\twriter := multipart.NewWriter(buf)',
  '\terr = apiform.MarshalRoot(r, writer)',
  '\tif err == nil {',
  '\t\terr = apiform.WriteExtras(writer, r.ExtraFields())',
  '\t}',
  '\tif err != nil {',
  '\t\twriter.Close()',
  '\t\treturn nil, "", err',
  '\t}',
  '\terr = writer.Close()',
  '\tif err != nil {',
  '\t\treturn nil, "", err',
  '\t}',
  '\treturn buf.Bytes(), writer.FormDataContentType(), nil',
];

/**
 * A v2 params struct's methods, by its encoding, below `URLQuery`'s doc comment: the query string's
 * `URLQuery()` with the SDK's `query_settings` (H:volume.go:177-182@8dd4897), a multipart body's
 * `MarshalMultipart()` (H:build.go:279-295@8dd4897), a JSON body's shadow methods, and none for
 * header fields alone (moved out of `ParamStructService` in task 636 fix round 1, unchanged).
 *
 * @param typeName - the struct's type name.
 * @param encoding - the struct's encoding.
 * @param querySettings - the SDK's `query_settings`.
 * @returns the methods' lines.
 */
export const toParamsMethodLines = (
  typeName: string,
  encoding: GoParamsEncoding,
  querySettings: IQuerySettingsModel,
): string[] => {
  if (encoding === GoParamsEncoding.query) {
    return [
      `func (r ${typeName}) URLQuery() (v url.Values, err error) {`,
      '	return apiquery.MarshalWithSettings(r, apiquery.QuerySettings{',
      `		ArrayFormat:  apiquery.${arrayQueryFormats[querySettings.arrayFormat]},`,
      `		NestedFormat: apiquery.${nestedQueryFormats[querySettings.nestedFormat]},`,
      '	})',
      '}',
    ];
  }
  if (encoding === GoParamsEncoding.headers) {
    return [];
  }
  if (encoding === GoParamsEncoding.multipart) {
    return [
      `func (r ${typeName}) MarshalMultipart() (data []byte, contentType string, err error) {`,
      ...multipartMarshalBodyLines,
      '}',
    ];
  }
  return toJsonMarshalMethodLines(typeName);
};

/**
 * A v2 params struct's methods, by its encoding (moved out of `ParamStructService` in M18 task
 * 1420): a whole body's marshal methods (`toWholeBodyMarshalMethodLines`); the query string's
 * `URLQuery`, after `MarshalMultipart` when the method also takes a raw body
 * (H:volume.go:197-222@8dd4897); else its encoding's methods (`toParamsMethodLines`). Query fields
 * beside a body add `URLQuery` after the body's methods (`hasQueryBesideBody`,
 * openai-go:conversations/item.go:1160-1173@e75e3aaf).
 *
 * @param struct - the struct.
 * @param querySettings - the SDK's `query_settings`.
 * @param urlQueryLines - its documented `URLQuery`.
 * @returns the methods' lines.
 */
export const toStructMethodLines = (
  struct: IGoParamsStruct,
  querySettings: IQuerySettingsModel,
  urlQueryLines: readonly string[],
): string[] => {
  const { typeName, encoding, wholeBodyFieldName } = struct;
  const queryLines = hasQueryBesideBody(struct) ? ['', ...urlQueryLines] : [];
  if (wholeBodyFieldName !== null) {
    return [...toWholeBodyMarshalMethodLines(typeName, wholeBodyFieldName), ...queryLines];
  }
  if (encoding === GoParamsEncoding.query) {
    const multipartLines = struct.isBesideRawBody
      ? [...toParamsMethodLines(typeName, GoParamsEncoding.multipart, querySettings), '']
      : [];
    return [...multipartLines, ...urlQueryLines];
  }
  return [...toParamsMethodLines(typeName, encoding, querySettings), ...queryLines];
};

/**
 * Whether a v1 params struct holds query fields beside its JSON body, so it declares `URLQuery`
 * after its `MarshalJSON` (M18 task 1420, UNCONFIRMED: v2's form in v1's,
 * openai-go:conversations/item.go:1160-1173@e75e3aaf).
 *
 * @param struct - the struct.
 * @returns whether it does.
 */
export const hasV1QueryBesideBody = ({ encoding, fields }: IGoV1ParamsStruct): boolean =>
  encoding === GoParamsEncoding.json && fields.some(isQueryField);
