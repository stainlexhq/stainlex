import {
  ArrayFormat,
  type IParameterModel,
  type IPropertyModel,
  type IQuerySettingsModel,
  NestedFormat,
  orderSchemaFields,
  ParameterLocation,
} from '@stainlex/sdk-model';

import { GoParamsEncoding } from '../enums/go-params-encoding.enum.js';
import type { IGoV1ParamsStruct } from '../interfaces/i-go-v1-params-struct.js';
import { toGoStringLiteral } from './go-string-literal.constant.js';

/**
 * Whether a params field is a header field, which a v1 params struct declares last and tags
 * `header:` (L:card.go:1324@008aeaf; M18 task 1331).
 *
 * @param field - a method's parameter or a model's property.
 * @returns whether it is a header parameter.
 */
export const isHeaderField = (field: IParameterModel | IPropertyModel): boolean =>
  'location' in field && field.location === ParameterLocation.header;

/**
 * Orders a v1 params struct's fields: its body or query fields, then its header fields, as L
 * declares `IdempotencyKey` after every body field (L:card.go:1303-1324@008aeaf); each run in the
 * SDK model's order (`orderSchemaFields`, M18 task 1368), so headers stay last under
 * `settings.sort_schema_properties: false` too.
 *
 * @param fields - a method's params fields or a model's properties.
 * @param isSorted - `false` under `settings.sort_schema_properties: false`.
 * @returns them in the order the struct declares them.
 */
export const orderV1ParamsFields = (
  fields: ReadonlyArray<IParameterModel | IPropertyModel>,
  isSorted: boolean,
): Array<IParameterModel | IPropertyModel> => [
  ...orderSchemaFields(
    fields.filter((field) => !isHeaderField(field)),
    isSorted,
  ),
  ...orderSchemaFields(fields.filter(isHeaderField), isSorted),
];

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
 * (L:card.go@008aeaf), or the one field that holds a list sent whole (`findArrayBody`), marshalled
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
 *   (L:card.go:1197, 1203, 1303, 1324@008aeaf; O:arrivalanddeparture.go:757@f279718), then
 *   `api:"required"` when required, then its `format` tag.
 * - The field that holds a list sent whole (`IGoV1ParamsStruct.arrayBody`) is the bare list, not a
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
  if (field === struct.arrayBody) {
    return [goType.replace(v1ParamsFieldPattern, '$1'), `json:"${wireName},required"`];
  }
  const key = isHeaderField(field) ? 'header' : struct.encoding;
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
