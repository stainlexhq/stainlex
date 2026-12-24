import {
  type IMethodModel,
  type IParameterModel,
  ParameterLocation,
  RequestEncoding,
  ResponseKind,
} from '@stainlex/sdk-model';
import type { IShapeRefusal } from '@stainlex/writer-kit';

import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoMethodResult } from '../interfaces/i-go-method-result.js';
import { goMethodRefusalRows } from './go-method-refusal-rows.constant.js';
import { findWholeBody, listPathArguments } from './go-written-scope.constant.js';
import { toGoStringLiteral } from './go-string-literal.constant.js';

/**
 * The `Accept` header a v2 method that returns raw bytes sends, prepended to its options after the
 * merge: `application/binary`, whatever media type the spec names (A:betafile.go:94@80df704, whose
 * operation's spec response is `application/octet-stream`, anthropic-04225437-openapi.yml:965).
 * One source shows it, so whether Stainless ever follows the spec's media type is UNCONFIRMED.
 */
export const goBinaryAcceptType = 'application/binary';

/**
 * The name of a raw body's argument: `body`, as H names it whatever the spec calls the body
 * (H:volume.go:76@8dd4897, whose spec body has no name, hypeman-ebac6953-openapi.yml:3656-3662).
 */
export const goRawBodyArgumentName = 'body';

/** The response kinds v2 hands the caller as the raw `*http.Response`. */
const rawResponseKinds: ReadonlySet<ResponseKind> = new Set([
  ResponseKind.binary,
  ResponseKind.text,
]);

/** The request encodings whose whole body v2 takes as one `io.Reader` argument. */
const rawBodyEncodings: ReadonlySet<RequestEncoding> = new Set([
  RequestEncoding.binary,
  RequestEncoding.text,
]);

/** Whether a method's body is binary or `text/*`, with its media type known. */
const isRawBodyEncoding = ({ requestEncoding, requestMediaType }: IMethodModel): boolean =>
  requestEncoding !== null && rawBodyEncodings.has(requestEncoding) && requestMediaType !== null;

/**
 * Whether a method returns its response raw, as `(res *http.Response, err error)`: a binary or
 * text response on v2 (A:betafile.go:90-101@80df704, `Download`). The caller reads and closes the
 * body, which `requestconfig` hands over undecoded for a `**http.Response` destination. A text
 * response is written the same way, UNCONFIRMED: no pin has one. v1 has no pin of either (K, O and L
 * declare no method returning `*http.Response`), so v1 refuses both.
 *
 * @param method - a written method.
 * @param surface - the SDK's surface.
 * @returns whether the response is raw.
 */
export const isRawResponse = (method: IMethodModel, surface: GoSurface): boolean =>
  surface === GoSurface.v2 &&
  method.pagination === null &&
  rawResponseKinds.has(method.responseKind);

/**
 * How a method with a raw response reads it (`GoServiceRenderer`): `(res *http.Response, err
 * error)` into `&res`, with an `Accept` header prepended after the options merge
 * (A:betafile.go:90-101@80df704): {@link goBinaryAcceptType} for bytes; for text, the spec's
 * response media type, UNCONFIRMED (no pin has a text response).
 *
 * @param method - a method with a raw response.
 * @returns the result's parts.
 */
export const toRawResponseResult = (method: IMethodModel): IGoMethodResult => {
  const acceptType =
    method.responseKind === ResponseKind.text && method.responseMediaType !== null
      ? method.responseMediaType
      : goBinaryAcceptType;
  return {
    methodNameSuffix: '',
    declarationLines: [],
    signature: '(res *http.Response, err error)',
    errorReturn: 'return nil, err',
    destination: '&res',
    finalReturn: '\treturn res, err',
    preludeLines: [
      `\topts = append([]option.RequestOption{option.WithHeader("Accept", ${toGoStringLiteral(acceptType)})}, opts...)`,
    ],
    isPaged: false,
  };
};

/**
 * Finds the parameter a v2 method takes its whole raw body in, `body io.Reader`, sent with
 * `option.WithRequestBody(<media type>, body)` (H:volume.go:76-78@8dd4897, `NewFromArchive`, whose
 * spec body is `application/gzip`, hypeman-ebac6953-openapi.yml:3656-3662).
 *
 * @remarks
 * - Written for a binary or a `text/*` body that is required, on a method whose other parameters
 *   are path or query parameters. Beside query fields it is H's one instance: the params argument
 *   is `params`, and the query struct declares a `MarshalMultipart` (which the body option
 *   overrides) before its `URLQuery` (H:volume.go:76-82, 185-222@8dd4897; task 639). The form
 *   without query fields is H's, less the params: UNCONFIRMED. Beside header or body fields no pin
 *   shows one, so it is refused.
 * - A text body is an `io.Reader` too, UNCONFIRMED: no pin takes one, and `WithRequestBody` takes
 *   only a reader or bytes.
 * - v1 writes it alike since M18 task 1335 (U-9): a positional `io.Reader` before the params, sent
 *   with `option.WithRequestBody` (CG:r2/bucketobject.go:169, 178,
 *   zero_trust/dlpdatasetupload.go:67, 70@08b721e2; L's `UploadEvidence`, L:dispute.go:187@008aeaf,
 *   is hand-written). Beside query fields it is H's v2 form ported to v1, UNCONFIRMED: no pin has
 *   both on one method.
 *
 * @param method - a written method.
 * @returns the body parameter, or `null` when the method has no written raw body.
 */
export const findRawBody = (method: IMethodModel): IParameterModel | null => {
  if (!isRawBodyEncoding(method)) {
    return null;
  }
  const body = method.parameters.find(
    ({ location, isPositional }) => location === ParameterLocation.body && isPositional,
  );
  const hasOnlyPathOrQueryParameters = method.parameters.every(
    (parameter) =>
      parameter === body ||
      parameter.location === ParameterLocation.query ||
      listPathArguments(method).includes(parameter),
  );
  return body?.isRequired === true && hasOnlyPathOrQueryParameters ? body : null;
};

/**
 * What a method's content asks for that its surface does not write, for the shape finder: a
 * response that is neither typed nor raw, a named whole body that is neither a written raw body
 * nor a list or map sent whole (`findWholeBody`; NDJSON bodies among them, design §5), and JSON-encoded
 * multipart parts, which no pin's params struct declares (v2 multipart fields are primitives and
 * files, `ParamTypeService`).
 *
 * @param method - a written method.
 * @param surface - the SDK's surface.
 * @param hasResultType - whether the surface's result-type rule types the response.
 * @returns the refusals, each through its registry row.
 */
export const listUnwrittenContentParts = (
  method: IMethodModel,
  surface: GoSurface,
  hasResultType: boolean,
): IShapeRefusal[] => {
  const isResponseRefused =
    method.pagination === null && !hasResultType && !isRawResponse(method, surface);
  const isBodyRefused =
    method.bodyParameterName !== null &&
    findRawBody(method) === null &&
    findWholeBody(method) === null;
  return [
    ...(isResponseRefused ? [{ row: goMethodRefusalRows.response }] : []),
    ...(isBodyRefused ? [{ row: goMethodRefusalRows.namedWholeBody }] : []),
    ...(method.jsonEncodedParts.length === 0
      ? []
      : [{ row: goMethodRefusalRows.jsonMultipartParts }]),
  ];
};

/**
 * A method without its written raw body, so the params rules see only the rest of its parameters.
 *
 * @param method - a written method.
 * @returns the method, less the parameter `findRawBody` finds, or the method itself.
 */
export const withoutRawBody = (method: IMethodModel): IMethodModel => {
  const rawBody = findRawBody(method);
  return rawBody === null
    ? method
    : { ...method, parameters: method.parameters.filter((parameter) => parameter !== rawBody) };
};

/**
 * The line that sends a method's written raw body with its media type, prepended to the merged
 * options (H:volume.go:77-78@8dd4897; CG:r2/bucketobject.go:178@08b721e2 on v1); none for a method
 * without one.
 *
 * @param method - a written method.
 * @returns the line, or none.
 */
export const toRawBodyOptionLines = (method: IMethodModel): string[] =>
  findRawBody(method) === null
    ? []
    : [
        `\topts = append([]option.RequestOption{option.WithRequestBody(${toGoStringLiteral(method.requestMediaType ?? '')}, ${goRawBodyArgumentName})}, opts...)`,
      ];

/**
 * The package a resource's raw bodies need: `io`, for `io.Reader`, when any method has one.
 *
 * @param methods - the resource's written methods.
 * @returns `['io']`, or none.
 */
export const listRawBodyImports = (methods: readonly IMethodModel[]): string[] =>
  methods.some((method) => findRawBody(method) !== null) ? ['io'] : [];
