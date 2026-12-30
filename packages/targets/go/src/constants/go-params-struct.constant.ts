import {
  type IMethodModel,
  type IParameterModel,
  orderSchemaFields,
  ParameterLocation,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import { GoParamsEncoding } from '../enums/go-params-encoding.enum.js';
import { GoParamsFieldRun, goParamsFieldRunOrder } from '../enums/go-params-field-run.enum.js';
import type { IGoParamsField } from '../interfaces/i-go-params-field.js';
import type { IGoParamsStruct } from '../interfaces/i-go-params-struct.js';
import { hasQueryBesideBody, isBarePrimitive } from './go-params-scope.constant.js';
import { findRawBody } from './go-raw-content.constant.js';
import { findWholeBody, listV1ParamsFields } from './go-written-scope.constant.js';
import { toGoStringLiteral, toGoStructTag } from './go-string-literal.constant.js';

/** The prefix of an optional or nullable primitive's Go type. */
export const optPrefix = 'param.Opt[';

/** The prefix of a constant's Go type. */
export const constantPrefix = 'constant.';

/**
 * The packages a v1 file's params structs use beyond `apijson` (moved out of
 * `V1ResourceFileService` in M18 task 1335): `param` for a params form or any params field, a
 * header one included (M18 task 1331), but not for a list or map sent whole, a bare list or map
 * (`findWholeBody`, M18 tasks 1334 and 1425); `bytes`, `mime/multipart` and `apiform` for a params struct beside a raw body,
 * whose `MarshalMultipart` uses them (M18 task 1335).
 *
 * @param paramsMethods - the file's methods with a params struct.
 * @param hasParamForm - whether the file declares a model's params form.
 * @param modulePath - the SDK's module path.
 * @returns the import paths.
 */
export const listV1ParamsImports = (
  paramsMethods: readonly IMethodModel[],
  hasParamForm: boolean,
  modulePath: string,
): string[] => {
  const hasParamField = paramsMethods.some((method) =>
    listV1ParamsFields(method).some((field) => field !== findWholeBody(method)),
  );
  const isBesideRawBody = paramsMethods.some((method) => findRawBody(method) !== null);
  return [
    ...(hasParamForm || hasParamField ? [`${modulePath}/internal/param`] : []),
    ...(isBesideRawBody ? ['bytes', 'mime/multipart', `${modulePath}/internal/apiform`] : []),
  ];
};

/**
 * The packages a v1 file's fields use: `time` for a `time.Time` field, `net/url` and `apiquery` for
 * a query field (moved out of `V1ResourceFileService` in M8 task 735, unchanged).
 *
 * @param hasTime - whether a field is a `time.Time`.
 * @param hasQuery - whether a params struct has a query field.
 * @param modulePath - the SDK's module path.
 * @returns the import paths.
 */
export const listV1FieldImports = (
  hasTime: boolean,
  hasQuery: boolean,
  modulePath: string,
): string[] => [
  ...(hasTime ? ['time'] : []),
  ...(hasQuery ? ['net/url', `${modulePath}/internal/apiquery`] : []),
];

/**
 * The run a params field is ordered in, by its requiredness and Go type (`ParamStructService`'s
 * field order; moved here in task 636 part B, unchanged).
 *
 * @param field - the field.
 * @param goType - its Go type.
 * @returns the run.
 */
export function toFieldRun(field: IGoParamsField, goType: string): GoParamsFieldRun {
  if (field.location === ParameterLocation.header) {
    return GoParamsFieldRun.header;
  }
  if (field.location === ParameterLocation.path) {
    return GoParamsFieldRun.path;
  }
  if (goType.startsWith(constantPrefix)) {
    return GoParamsFieldRun.constant;
  }
  const isOpt = goType.startsWith(optPrefix);
  if (field.isRequired) {
    return isOpt ? GoParamsFieldRun.requiredOpt : GoParamsFieldRun.requiredOther;
  }
  return isOpt ? GoParamsFieldRun.optionalOpt : GoParamsFieldRun.optionalOther;
}

/**
 * The packages a v2 params struct's encoding uses: `apijson` and `param` for a JSON body, `net/url`
 * and `apiquery` for the query string, `bytes`, `mime/multipart` and `apiform` for a multipart body.
 *
 * @param encoding - the struct's encoding.
 * @param modulePath - the SDK's module path.
 * @returns the import paths.
 */
export function listEncodingImports(encoding: GoParamsEncoding, modulePath: string): string[] {
  const encodingImports: Record<GoParamsEncoding, string[]> = {
    [GoParamsEncoding.json]: [`${modulePath}/internal/apijson`, `${modulePath}/packages/param`],
    [GoParamsEncoding.query]: ['net/url', `${modulePath}/internal/apiquery`],
    [GoParamsEncoding.multipart]: ['bytes', 'mime/multipart', `${modulePath}/internal/apiform`],
    [GoParamsEncoding.headers]: [],
  };
  return encodingImports[encoding];
}

/**
 * The packages a params struct that holds its body whole (`findWholeBodyModelName`) marshals it
 * with: `apijson`, and `internal/encoding/json` under the name `shimjson` (H:instance.go:15,
 * 17@8dd4897), in place of its encoding's (`listEncodingImports`).
 *
 * @param modulePath - the SDK's module path.
 * @returns the import paths; `GoSourceService.renderImports` names the second `shimjson`.
 */
export const listWholeBodyImports = (modulePath: string): string[] => [
  `${modulePath}/internal/apijson`,
  `${modulePath}/internal/encoding/json`,
];

/**
 * The packages a params struct's own declaration uses: its encoding's (`listEncodingImports`), or a
 * whole body's (`listWholeBodyImports`), a raw body's multipart ones beside them, the query
 * string's beside a body (`hasQueryBesideBody`, M18 task 1420), then `param` for a
 * `param.Opt` field, `io` for a file, `time` for a `time.Time` field (M18 task 1338) and
 * `shared/constant` for a constant (moved out of
 * `ParamStructService.listImports` in task 639).
 *
 * @param struct - the struct.
 * @param goTypes - its fields' Go types.
 * @param modulePath - the SDK's module path.
 * @returns the import paths, unsorted.
 */
export const listStructImports = (
  struct: IGoParamsStruct,
  goTypes: readonly string[],
  modulePath: string,
): string[] => [
  ...(struct.wholeBodyFieldName === null
    ? listEncodingImports(struct.encoding, modulePath)
    : listWholeBodyImports(modulePath)),
  ...(struct.isBesideRawBody ? listEncodingImports(GoParamsEncoding.multipart, modulePath) : []),
  ...(hasQueryBesideBody(struct) ? listEncodingImports(GoParamsEncoding.query, modulePath) : []),
  ...(goTypes.some((goType) => goType.startsWith(optPrefix))
    ? [`${modulePath}/packages/param`]
    : []),
  ...(goTypes.some((goType) => goType.startsWith('io.')) ? ['io'] : []),
  ...(goTypes.some((goType) => goType.includes('time.Time')) ? ['time'] : []),
  ...(goTypes.some((goType) => goType.startsWith(constantPrefix))
    ? [`${modulePath}/shared/constant`]
    : []),
];

/**
 * A v2 method's params fields as its struct holds them: each parameter as it is, except that a body
 * held whole (`findWholeBodyModelName`) is one required field in place of the body fields, named and
 * typed for the model, with no description (H:instance.go:1781-1784@8dd4897).
 *
 * @param parameters - the method's params fields (`listParamsFields`).
 * @param wholeBodyModelName - the model the body is held whole as, or `null`.
 * @returns the fields, in the parameters' order.
 */
export const toParamsStructFields = (
  parameters: readonly IParameterModel[],
  wholeBodyModelName: string | null,
): IGoParamsField[] => {
  const fields = parameters.map(
    ({ wireName, name, type, isRequired, description, deprecation, location }) => ({
      wireName,
      name,
      type,
      isRequired,
      description,
      deprecation,
      location,
    }),
  );
  const bodyIndex = fields.findIndex(({ location }) => location === ParameterLocation.body);
  if (wholeBodyModelName === null || bodyIndex < 0) {
    return fields;
  }
  const wholeBodyField: IGoParamsField = {
    wireName: wholeBodyModelName,
    name: wholeBodyModelName,
    type: {
      kind: TypeReferenceKind.model,
      name: wholeBodyModelName,
      isNullable: false,
      isEmptyObject: false,
    },
    isRequired: true,
    description: null,
    deprecation: null,
    location: ParameterLocation.body,
    isWholeBody: true,
  };
  const otherFields = fields.filter(({ location }) => location !== ParameterLocation.body);
  return [...otherFields.slice(0, bodyIndex), wholeBodyField, ...otherFields.slice(bodyIndex)];
};

/**
 * The sentence a params struct's doc ends with, naming its required fields in wire order: "The
 * property X is required." or "The properties A, B are required." (H:ingress.go:148, 206@8dd4897).
 *
 * @param requiredNames - the required fields' Go names.
 * @returns the sentence, or `null` when none is required.
 */
export function toRequiredFieldsLine(requiredNames: readonly string[]): string | null {
  const isOne = requiredNames.length === 1;
  return requiredNames.length === 0
    ? null
    : `The ${isOne ? 'property' : 'properties'} ${requiredNames.join(', ')} ${isOne ? 'is' : 'are'} required.`;
}

/**
 * A constant params field's value, for its `default:"…"` tag (A:message.go:6613-6614@80df704).
 *
 * @param field - the field.
 * @returns the value, or `''` for a field that is not a constant.
 */
export function toConstantValue(field: IGoParamsField): string {
  return field.type.kind === TypeReferenceKind.constant ? String(field.type.value) : '';
}

/** The format a multipart file field keeps in its `format` tag (H:build.go:247@8dd4897). */
const goBinaryFormat = 'binary';

/** The Go type of a multipart file field (H:build.go:247@8dd4897). */
const fileType = 'io.Reader';

/**
 * The type of a file field: `io.Reader` for a required, non-nullable binary file in a multipart
 * body (H:build.go:247@8dd4897); any other file is refused (`ParamTypeService`; moved here in task
 * 636 B2, unchanged).
 *
 * @param field - a params field holding a file.
 * @param encoding - its struct's encoding.
 * @returns the Go type, or `null` when v2 does not write it.
 */
export function toFileFieldType(field: IGoParamsField, encoding: GoParamsEncoding): string | null {
  const { type } = field;
  const isWrittenFile =
    encoding === GoParamsEncoding.multipart &&
    field.isRequired &&
    !type.isNullable &&
    type.kind === TypeReferenceKind.primitive &&
    type.format === goBinaryFormat;
  return isWrittenFile ? fileType : null;
}

/**
 * The type whose values a params field's doc lists: a list's inline enum items or a map's inline enum
 * values, whose `[]string` or `map[string]string` names no enum (`AllowedCallers`,
 * A:message.go:1039-1040@80df704; the map by the same rule, UNCONFIRMED), else the field's own type
 * (`ParamStructService`; moved here in task 639, unchanged).
 *
 * @param type - the field's type.
 * @returns the type whose enum values the doc lists.
 */
export function toDocumentedEnumType(type: TypeReference): TypeReference {
  if (type.kind === TypeReferenceKind.array && type.items.kind === TypeReferenceKind.enum) {
    return type.items;
  }
  return type.kind === TypeReferenceKind.object &&
    type.additionalProperties?.kind === TypeReferenceKind.enum
    ? type.additionalProperties
    : type;
}

/**
 * Says in a nullable enum field's doc how `null` is sent: the field's Go type is a string type, which holds
 * none (`isUnwrittenV2Nullable`), so it is set as an extra field of the struct.
 *
 * @param field - the field.
 * @returns the sentence after its values, or `''` for any other field.
 */
export const toEnumNullNote = ({ type, wireName }: IGoParamsField): string =>
  type.kind === TypeReferenceKind.enum && type.isNullable
    ? ` To send null, call SetExtraFields(map[string]any{${toGoStringLiteral(wireName)}: nil}) on this struct.`
    : '';

/**
 * A params map of a declared model, `map[string]<Model>Param`, on either surface (M18 task 1425):
 * pinned on v2 as a params field (`Configs map[string]BetaMCPToolConfigParam`,
 * A:betamessage.go:4164@80df704), and on v1 by the analogy of K's named map of params forms
 * (`InlinePreferenceSetRequestParam map[string]PreferenceSetRequestParam`,
 * K:recipientpreference.go:34@4b86a0d), UNCONFIRMED, U-44. Nullable values are refused.
 *
 * @param values - the map's value type (`GoTypeService.findMapValues`), or `null` for no map.
 * @param toFormName - the surface's Go name of a model's params form, or `null` when it is not
 *   written.
 * @returns the map's Go type, or `null` when the values are no written params form.
 */
export const toFormMapType = (
  values: TypeReference | null,
  toFormName: (modelName: string) => string | null,
): string | null => {
  const isModelMap = values?.kind === TypeReferenceKind.model && !values.isNullable;
  const formName = isModelMap ? toFormName(values.name) : null;
  return formName === null ? null : `map[string]${formName}`;
};

/**
 * A params field's tags, by its location, encoding and Go type (`ParamStructService`'s tag rule;
 * moved here in task 639). Since task 639 an inline object's validated enum, a `string`, takes
 * `omitzero` too (`Mode string \`json:"mode,omitzero"\``, H:instance.go:1632@8dd4897). Since M18
 * task 1422 a query field keeps its format tag after `query:` (`Time param.Field[time.Time]
 * \`query:"time" format:"date-time"\``, O:arrivalanddeparture.go:779@f279718, v1), UNCONFIRMED on v2.
 *
 * @param field - the field.
 * @param goType - its Go type.
 * @param encoding - its struct's encoding.
 * @param formatTag - its ` format:"…"` tag, or `''` (`GoTypeService.toFormatTag`).
 * @returns the struct tag as a Go literal (`toGoStructTag`), its wire name escaped (`toGoStringLiteral`).
 */
export function toParamsFieldTag(
  field: IGoParamsField,
  goType: string,
  encoding: GoParamsEncoding,
  formatTag: string,
): string {
  const { wireName } = field;
  if (field.location === ParameterLocation.header) {
    return toGoStructTag(`header:${toGoStringLiteral(`${wireName},omitzero`)} json:"-"`);
  }
  if (field.location === ParameterLocation.path) {
    return toGoStructTag(`path:${toGoStringLiteral(wireName)} api:"required" json:"-"`);
  }
  if (goType.startsWith(constantPrefix)) {
    return toGoStructTag(
      `json:${toGoStringLiteral(wireName)} default:${toGoStringLiteral(toConstantValue(field))}`,
    );
  }
  const isBare = isBarePrimitive(goType) && field.type.kind !== TypeReferenceKind.enum;
  const omitzero = isBare ? '' : ',omitzero';
  const api = field.isRequired ? ' api:"required"' : '';
  if (encoding === GoParamsEncoding.query) {
    const tags = `query:${toGoStringLiteral(`${wireName}${omitzero}`)}${api}${formatTag} json:"-"`;
    return toGoStructTag(tags);
  }
  return toGoStructTag(`json:${toGoStringLiteral(`${wireName}${omitzero}`)}${api}${formatTag}`);
}

/**
 * Orders a params struct's fields in six runs, each in `orderSchemaFields` order (the SDK's
 * field order, `settings.sort_schema_properties`): the required
 * `param.Opt` fields, the other required fields, the optional `param.Opt` fields, the other
 * optional fields, the constants, then the header fields (`ParamStructService`; moved here in task 639, unchanged).
 *
 * @remarks
 * - Required `param.Opt` first: in all 10 of A's params structs whose required fields mix a
 *   `param.Opt` with other kinds, it leads (`DocumentTitle` before `CitedText`,
 *   A:betamessage.go:606-610@80df704).
 * - Optional `param.Opt` first: in all 11 H params structs that mix it with other optional
 *   fields (`HealthCheckParam`, H:instance.go:449-466@8dd4897; task 448 review, I1).
 * - Constants last: in all 123 of A's params structs with a constant field, the constants follow
 *   every other field, in wire order (`PlainTextSourceParam`, A:message.go:4120-4126@80df704).
 * - Headers last: in all 26 of A's params structs with a header field, it follows every other
 *   field (`BetaFileListParams`, A:betafile.go:205-219@80df704); none has a constant too, and a
 *   header beside a constant is refused.
 * - A required run mixing primitives with models keeps wire order, UNCONFIRMED: H's one such
 *   struct, `SetSnapshotScheduleRequestParam`, is in both wire and kind order
 *   (H:instance.go:1116-1121@8dd4897).
 */
export function orderParamsFields(
  fields: readonly IGoParamsField[],
  isSorted: boolean,
  toGoType: (field: IGoParamsField) => string,
): IGoParamsField[] {
  const runs = new Map(fields.map((field) => [field, toFieldRun(field, toGoType(field))]));
  const ordered = orderSchemaFields(fields, isSorted);
  return goParamsFieldRunOrder.flatMap((run) => ordered.filter((field) => runs.get(field) === run));
}
