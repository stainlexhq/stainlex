import {
  type IClientModel,
  type IHeaderEntryModel,
  type IMethodModel,
  type IObjectTypeReference,
  type IParameterModel,
  resolveNamedJsonAccept,
  resolveNamedJsonMediaType,
  ResponseKind,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import { goOptionsMemberName } from './go-target.constant.js';
import {
  hasSecuritySelection,
  isParamsArgumentSent,
  requireHttpMethodConstant,
} from './go-written-scope.constant.js';
import { toGoStringLiteral } from './go-string-literal.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoMethodResult } from '../interfaces/i-go-method-result.js';
import type { IGoPathValue } from '../interfaces/i-go-path-value.js';

/**
 * How a paged method reads its page (A:messagebatch.go:83-98@80df704): `var raw` first, the raw
 * response kept through `option.WithResponseInto`, and the page returned once it has its config.
 *
 * @param pageType - the page's Go type, for example `pagination.CursorPage[Account]`.
 * @returns the result.
 */
export const toPagedResult = (pageType: string): IGoMethodResult => ({
  methodNameSuffix: '',
  declarationLines: ['\tvar raw *http.Response'],
  signature: `(res *${pageType}, err error)`,
  errorReturn: 'return nil, err',
  destination: '&res',
  finalReturn: '\treturn res, nil',
  preludeLines: ['\topts = append([]option.RequestOption{option.WithResponseInto(&raw)}, opts...)'],
  isPaged: true,
});

/**
 * How a method with no response reads its result: only an error, with an `Accept` header of any
 * type prepended (H:image.go:58-80@8dd4897; L:authrulev2.go:106-116@008aeaf).
 */
export const noResponseResult: IGoMethodResult = {
  methodNameSuffix: '',
  declarationLines: [],
  signature: '(err error)',
  errorReturn: 'return err',
  destination: 'nil',
  finalReturn: '\treturn err',
  preludeLines: [
    '\topts = append([]option.RequestOption{option.WithHeader("Accept", "*/*")}, opts...)',
  ],
  isPaged: false,
};

/**
 * How a method reads a decoded response (L:card.go:64-73@008aeaf).
 *
 * @param resultType - the Go type `res` points at, for example `Card`.
 * @returns the result.
 */
export const toDecodedResult = (resultType: string): IGoMethodResult => ({
  methodNameSuffix: '',
  declarationLines: [],
  signature: `(res *${resultType}, err error)`,
  errorReturn: 'return nil, err',
  destination: '&res',
  finalReturn: '\treturn res, err',
  preludeLines: [],
  isPaged: false,
});

/**
 * A decoded or paged result that asks for the response by the JSON type its spec names, when that is not the
 * `application/json` that `requestconfig` asks for (`resolveNamedJsonAccept`). UNCONFIRMED: no Go pin has one.
 *
 * @param method - the method.
 * @param result - how it reads its result.
 * @returns the result, its prelude asking for the type; or as given.
 */
export const withNamedJsonAccept = (
  method: IMethodModel,
  result: IGoMethodResult,
): IGoMethodResult => {
  const accept = resolveNamedJsonAccept(method);
  return accept === null
    ? result
    : {
        ...result,
        preludeLines: prependResourceHeaders(result.preludeLines, [
          { name: 'Accept', value: accept },
        ]),
      };
};

/**
 * The line that merges a service's options into a call's (H:image.go:43@8dd4897). A method's own
 * `default_request_options` (F12 contract 2) go between the two, so they beat the client's and the
 * service's options and a call's own option beats them (ruling M2-Q45): its timeout as
 * `option.WithRequestTimeout`, which `requestconfig` sends as `X-Stainless-Timeout`
 * (H internal/requestconfig/requestconfig.go:164, 188-194@8dd4897), and its retries as
 * `option.WithMaxRetries`. No pinned Go SDK writes a configured method default, so where the line
 * puts them is UNCONFIRMED; both options are H's own, and the line adds no public shape.
 *
 * @param method - a written method.
 * @returns the line, tab-indented.
 */
export const toOptionsMergeLine = ({ requestDefaults }: IMethodModel): string => {
  const timeoutMs = requestDefaults?.timeoutMs ?? null;
  const maxRetries = requestDefaults?.maxRetries ?? null;
  const defaults = [
    ...(timeoutMs === null
      ? []
      : [`option.WithRequestTimeout(${String(timeoutMs)} * time.Millisecond)`]),
    ...(maxRetries === null ? [] : [`option.WithMaxRetries(${String(maxRetries)})`]),
  ];
  const merged = defaults.length === 0 ? '' : `[]option.RequestOption{${defaults.join(', ')}}, `;
  return `\topts = slices.Concat(r.${goOptionsMemberName}, ${merged}opts)`;
};

/** How a method's line that prepends options to the call's starts. */
const prependedOptionsHead = '\topts = append([]option.RequestOption{';

/**
 * The `Content-Type` of a JSON body whose media type is not `application/json`, which `requestconfig`
 * would send (F19). UNCONFIRMED: no Go pin has such a body, so its place is the resource headers'.
 *
 * @param method - a written method.
 * @returns the header, or none.
 */
export const listContentTypeHeaders = (method: IMethodModel): IHeaderEntryModel[] => {
  const mediaType = resolveNamedJsonMediaType(method);
  return mediaType === null ? [] : [{ name: 'Content-Type', value: mediaType }];
};

/**
 * A method's prelude lines with its resource's default headers (F10,
 * `resources.*.default_request_options.headers`), then its own `Content-Type`
 * (`listContentTypeHeaders`), prepended as `option.WithHeader`, first, in the
 * method's own prepended-options line when it has one, else in a line of their own
 * (A:betafile.go:54, 79, 95@80df704; A:betamessagebatch.go:185@80df704). Prepended, they go before
 * the client's and the call's options, so a header a call sets wins. That A's header comes from a
 * resource's `default_request_options.headers` is UNCONFIRMED (task 463 evidence survey). Prepended
 * before `r.Options`, a header the client's options set would beat it, unlike D67's order; the client's
 * default headers are not written yet, so no SDK shows the difference.
 *
 * @param preludeLines - the method's prelude lines.
 * @param headers - the resource's default headers, ancestors' first, then the method's own.
 * @returns the lines.
 */
export const prependResourceHeaders = (
  preludeLines: readonly string[],
  headers: readonly IHeaderEntryModel[],
): string[] => {
  if (headers.length === 0) {
    return [...preludeLines];
  }
  const headerOptions = headers
    .map(
      ({ name, value }) =>
        `option.WithHeader(${toGoStringLiteral(name)}, ${toGoStringLiteral(value)})`,
    )
    .join(', ');
  const [firstLine, ...otherLines] = preludeLines;
  if (firstLine?.startsWith(prependedOptionsHead) === true) {
    return [
      `${prependedOptionsHead}${headerOptions}, ${firstLine.slice(prependedOptionsHead.length)}`,
      ...otherLines,
    ];
  }
  return [`${prependedOptionsHead}${headerOptions}}, opts...)`, ...preludeLines];
};

/** A path template's parameter, `{name}`, which `fmt.Sprintf` fills with `%s`. */
const pathParameterPattern = /\{[^}]+\}/g;

/**
 * Under per-endpoint security, the line that gives the request its operation's security
 * alternatives (F11 contract 5). It is the last option, so every credential option, the client's
 * and the call's, is applied before `requestconfig.WithSecurity` picks the first alternative
 * whose credentials are set. An operation with no effective security sends `{}`, nothing. Scopes
 * are sorted and de-duplicated, as the token cache keys them. No pinned Go SDK selects per
 * endpoint, so the line departs from H's method body (UNCONFIRMED); `requestconfig` is internal,
 * so it adds no public shape.
 *
 * @param method - a written method.
 * @param client - the client model.
 * @returns the line, or none without per-endpoint security.
 */
export const toSecurityLines = (method: IMethodModel, client: IClientModel): string[] => {
  if (!hasSecuritySelection(client)) {
    return [];
  }
  const alternatives =
    method.securityAlternatives.length === 0 ? [[]] : method.securityAlternatives;
  const literals = alternatives.map((alternative) => {
    const entries = alternative.map(({ schemeName, scopes }) => {
      const sorted = [...new Set(scopes)].sort().map((scope) => toGoStringLiteral(scope));
      const value = sorted.length === 0 ? 'nil' : `{${sorted.join(', ')}}`;
      return `${toGoStringLiteral(schemeName)}: ${value}`;
    });
    return `requestconfig.SecurityAlternative{${entries.join(', ')}}`;
  });
  return [`\topts = append(opts, requestconfig.WithSecurity(${literals.join(', ')}))`];
};

/**
 * The path, relative to the base URL: a string literal, or `fmt.Sprintf` with one verb per path
 * parameter in path order, with no escaping (go-output-observed-v1, "Query, multipart and path";
 * O:agency.go:44@f279718): `%s` for a string, `%v` for any other type (WG pet.go:52@21c4647e on
 * v1; GG fastedge/app.go:111@b5bb6af9 on v2; CG zero_trust/dlpdatasetupload.go:79@08b721e2, both
 * in one path).
 *
 * @param path - the method's path template.
 * @param values - what fills each path parameter, in path order.
 * @returns the Go expression.
 */
export const toPathExpression = (path: string, values: readonly IGoPathValue[]): string => {
  const relativePath = path.replace(/^\//, '');
  if (values.length === 0) {
    return toGoStringLiteral(relativePath);
  }
  const verbs = values.map(({ isString }) => (isString ? '%s' : '%v'));
  let index = 0;
  const format = relativePath
    .replaceAll('%', '%%')
    .replace(pathParameterPattern, () => verbs[index++] ?? '%s');
  const expressions = values.map(({ expression }) => expression);
  return `fmt.Sprintf(${toGoStringLiteral(format)}, ${expressions.join(', ')})`;
};

/**
 * The lines that send one header field before the options merge (M18 task 1331): a v2 list adds
 * each item (A:betafile.go:51-53@80df704); a scalar is sent when set, on v1 as L sends its
 * `Idempotency-Key` (`if params.IdempotencyKey.Present`, `fmt.Sprintf("%v", params.IdempotencyKey)`,
 * L:card.go:54-55@008aeaf), on v2 by the same form over `param.Opt` (`Valid()`, its `Value`),
 * UNCONFIRMED: no v2 pin has a scalar header.
 *
 * @param field - the field, as `<params argument>.<Go field name>`.
 * @param header - the header parameter.
 * @param surface - the SDK's surface.
 * @returns the lines.
 */
export const toHeaderLines = (
  field: string,
  header: IParameterModel,
  surface: GoSurface,
): string[] => {
  const name = toGoStringLiteral(header.wireName);
  if (header.type.kind === TypeReferenceKind.array) {
    return [
      `\tfor _, v := range ${field} {`,
      `\t\topts = append(opts, option.WithHeaderAdd(${name}, fmt.Sprintf("%v", v)))`,
      '\t}',
    ];
  }
  const isV1 = surface === GoSurface.v1;
  return [
    `\tif ${field}${isV1 ? '.Present' : '.Valid()'} {`,
    `\t\topts = append(opts, option.WithHeader(${name}, fmt.Sprintf("%v", ${field}${isV1 ? '' : '.Value'})))`,
    '\t}',
  ];
};

/**
 * A method's path lines: each string path value refused when empty, naming its wire name
 * (L:card.go:66-69@008aeaf), none for an integer or a number (WG pet.go:50-52@21c4647e), then the
 * path (`toPathExpression`).
 *
 * @param path - the method's path template.
 * @param values - what fills each path parameter, in path order.
 * @param errorReturn - the method's return on an error, for example `return nil, err`.
 * @returns the lines.
 */
export const toPathLines = (
  path: string,
  values: readonly IGoPathValue[],
  errorReturn: string,
): string[] => [
  ...values
    .filter(({ isString }) => isString)
    .flatMap(({ expression, wireName }) => [
      `\tif ${expression} == "" {`,
      `\t\terr = errors.New("missing required ${wireName} parameter")`,
      `\t\t${errorReturn}`,
      '\t}',
    ]),
  `\tpath := ${toPathExpression(path, values)}`,
];

/**
 * The request and the return: `ExecuteNewRequest` for an unpaged method, `NewRequestConfig` then
 * `Execute` and `SetPageConfig` for a paged one (A:messagebatch.go:88-100@80df704). The params
 * argument is sent, or `nil` when there is none or it holds only header or path fields
 * (`isParamsArgumentSent`).
 *
 * @param method - a written method.
 * @param paramsArgument - its params argument's name, or `null` when it has none.
 * @param result - how it reads its result.
 * @returns the lines.
 */
export const toRequestLines = (
  method: IMethodModel,
  paramsArgument: string | null,
  result: IGoMethodResult,
): string[] => {
  const sentArgument =
    paramsArgument !== null && isParamsArgumentSent(method) ? paramsArgument : 'nil';
  const call = `ctx, ${requireHttpMethodConstant(method)}, path, ${sentArgument}, ${result.destination}, opts...`;
  if (!result.isPaged) {
    return [`\terr = requestconfig.ExecuteNewRequest(${call})`, result.finalReturn];
  }
  return [
    `\tcfg, err := requestconfig.NewRequestConfig(${call})`,
    '\tif err != nil {',
    '\t\treturn nil, err',
    '\t}',
    '\terr = cfg.Execute()',
    '\tif err != nil {',
    '\t\treturn nil, err',
    '\t}',
    '\tres.SetPageConfig(cfg, raw)',
    result.finalReturn,
  ];
};

/** An object a method decodes from its whole JSON body, unpaged and with no envelope, or `null`. */
const findWholeObjectResponse = (method: IMethodModel): IObjectTypeReference | null => {
  const { responseType } = method;
  const isWholeObject =
    method.pagination === null &&
    method.responseKind === ResponseKind.json &&
    method.responseEnvelopeProperty === null &&
    responseType?.kind === TypeReferenceKind.object;
  return isWholeObject ? responseType : null;
};

/**
 * The JSON object a method answers with that no config model declares, which is written as the
 * method's own struct (`ResponseTypeService.toMethodResponse`): an object type, not a map, decoded
 * from the whole body (no envelope), of a method that is not paged (a page's response is the
 * page's). Every pin is a `$ref` to a schema no model declares (H:health.go:36@8dd4897,
 * A:betaskill.go:117@80df704); an inline `object` schema is matched by the same rule, UNCONFIRMED
 * (a composition: the SDK model does not tell the two apart).
 *
 * @param method - a written method.
 * @returns the object, or `null` when the method answers with something else.
 */
export const findMethodResponseObject = (method: IMethodModel): IObjectTypeReference | null => {
  const responseType = findWholeObjectResponse(method);
  return responseType?.additionalProperties === null ? responseType : null;
};

/**
 * The JSON map a method answers with, which is written as the method's own named map type
 * (`type StoreInventoryResponse map[string]int64` and `res *StoreInventoryResponse`,
 * WG:store.go:45, 52@21c4647e; task 1332, U-8): a non-nullable object with only
 * `additionalProperties`, decoded from the whole body of a method that is not paged. Whether its
 * values are written is `GoTypeService.toMapType`'s. Seen on v1 only; the same form on v2 is
 * UNCONFIRMED (no v2 pin answers with a top-level map).
 *
 * @param method - a written method.
 * @returns the map, or `null` when the method answers with something else.
 */
export const findMethodResponseMap = (method: IMethodModel): IObjectTypeReference | null => {
  const responseType = findWholeObjectResponse(method);
  if (responseType === null) {
    return null;
  }
  const isMap =
    responseType.additionalProperties !== null &&
    !responseType.isNullable &&
    responseType.properties.length === 0 &&
    responseType.composedModels.length === 0 &&
    responseType.unmergedTypes.length === 0;
  return isMap ? responseType : null;
};

/**
 * The page item a paged method's own response struct is written for, named as an unpaged method's
 * (`<Prefix><Method>Response`): an object type no model declares, not a map and not nullable, as
 * L's `pagination.CursorPage[ExternalBankAccountListResponse]` (L:externalbankaccount.go:76,
 * 926@008aeaf) and A's `pagination.PageCursor[BetaSkillListResponse]` (A:betaskill.go:76,
 * 215@80df704) are. Spotify's `allOf` item merges into such an object, matched by the same rule,
 * UNCONFIRMED: no pin pages an `allOf` item (U-50; M18 task 1434).
 *
 * @param method - a written method.
 * @returns the item, or `null` when the method is not paged or its item is something else.
 */
export const findPageItemObject = (method: IMethodModel): IObjectTypeReference | null => {
  const itemType = method.pagination?.itemType;
  const isItemObject =
    itemType?.kind === TypeReferenceKind.object &&
    !itemType.isNullable &&
    itemType.additionalProperties === null;
  return isItemObject ? itemType : null;
};
