import type { IOpenApiMediaType } from '@stainlex/openapi';

import { RequestEncoding } from '../enums/request-encoding.enum.js';
import { ResponseKind } from '../enums/response-kind.enum.js';
import type { IEndpointBody } from '../interfaces/i-endpoint-body.js';
import type { IMethodModel } from '../interfaces/i-method-model.js';
import { isJsonMediaType, jsonMediaType, toMediaTypeEssence } from './openapi.constant.js';

/** The multipart media type a file upload is sent as (F15, RFC 7578). */
export const multipartFormMediaType = 'multipart/form-data';

/** The form media type a body is sent as with the F19 query rules (F15 out of scope). */
export const formUrlEncodedMediaType = 'application/x-www-form-urlencoded';

/** The server-sent-events media type (F14). */
export const eventStreamMediaType = 'text/event-stream';

/** The prefix of every text media type, whose body is a string (MB-3, MB-4). */
const textMediaTypePrefix = 'text/';

/** The `Accept` of a response of any media type. */
const anyMediaType = '*/*';

/**
 * A media type's essence as HTTP writes one: a `type/subtype` pair of tokens (RFC 9110 §8.3.1 and
 * §5.6.2). A spec `content` key that is not one, such as Cloudflare's `string`, cannot be sent.
 */
const mediaTypeEssencePattern = /^[!#$%&'*+.^_`|~0-9a-z-]+\/[!#$%&'*+.^_`|~0-9a-z-]+$/;

/** What the `charset` parameter of a media type starts with, after its semicolon. */
const charsetParameterPattern = /^\s*charset\s*=/iu;

/** The NDJSON media type, whose request body is sent as raw bytes (`RequestEncoding.ndjson`, F15). */
const ndjsonMediaType = 'application/x-ndjson';

/**
 * The JSON Lines media types, one JSON value per line: a `jsonl` response kind (MB-1), and as
 * request bodies the NDJSON one is sent raw while the others are refused (M2-Q22). The one list both
 * directions read.
 */
export const jsonLinesMediaTypes: readonly string[] = [
  ndjsonMediaType,
  'application/jsonl',
  'application/x-jsonl',
];

/**
 * The request encodings whose body is read like a JSON object body: its schema's properties are
 * the method's body parameters (F15).
 */
export const fieldRequestEncodings: readonly RequestEncoding[] = [
  RequestEncoding.json,
  RequestEncoding.multipart,
  RequestEncoding.formUrlEncoded,
];

/**
 * Lists the parts of a multipart body that a media type's `encoding` sends as JSON (F15).
 *
 * @param content - the body's `content`, by media type, or `null` when it declares none.
 * @param mediaType - the media type the body travels as.
 * @returns the names of the parts whose `contentType` is a JSON type, in spec order.
 */
export const listJsonEncodedParts = (
  content: Readonly<Record<string, IOpenApiMediaType>> | null,
  mediaType: string,
): string[] =>
  Object.entries(content?.[mediaType]?.encoding ?? {})
    .filter(([, { contentType }]) => contentType !== undefined && isJsonMediaType(contentType))
    .map(([name]) => name);

/**
 * Reads how a request body travels from the media type it is sent as (F15, MB-3, M2-Q22).
 *
 * @param mediaType - the chosen media type, or `null` when the endpoint takes no body.
 * @returns `json` for a JSON type, `multipart` and `formUrlEncoded` for the two form types,
 *   `ndjson` for `application/x-ndjson`, `jsonl` for the other JSON Lines types, `text` for `text/*`,
 *   `binary` for any other type, wildcard ranges such as `application/` plus a star and the all-types
 *   range included (UNCONFIRMED); `null` for no
 *   body. Case and parameters are ignored (`toMediaTypeEssence`).
 */
export const toRequestEncoding = (mediaType: string | null): RequestEncoding | null => {
  if (mediaType === null) {
    return null;
  }
  const essence = toMediaTypeEssence(mediaType);
  if (isJsonMediaType(essence)) {
    return RequestEncoding.json;
  }
  if (essence === multipartFormMediaType) {
    return RequestEncoding.multipart;
  }
  if (essence === formUrlEncodedMediaType) {
    return RequestEncoding.formUrlEncoded;
  }
  if (essence === ndjsonMediaType) {
    return RequestEncoding.ndjson;
  }
  if (jsonLinesMediaTypes.includes(essence)) {
    return RequestEncoding.jsonl;
  }
  return essence.startsWith(textMediaTypePrefix) ? RequestEncoding.text : RequestEncoding.binary;
};

/**
 * Reads how a method's request body travels: its encoding, and the multipart parts sent as JSON.
 *
 * @param requestBody - the endpoint's request body, or `null` when it takes none.
 * @returns the `requestEncoding` and `jsonEncodedParts` of the method.
 */
export const readRequestBodyEncoding = (
  requestBody: IEndpointBody | null,
): Pick<IMethodModel, 'requestEncoding' | 'jsonEncodedParts'> => ({
  requestEncoding: toRequestEncoding(requestBody?.mediaType ?? null),
  jsonEncodedParts: requestBody?.jsonEncodedParts ?? [],
});

/**
 * Resolves the media type a method must name for its JSON body, because its runtime would send
 * `application/json`.
 *
 * @param method - the method.
 * @returns the media type as the spec writes it (`application/vnd.api+json`,
 *   `application/merge-patch+json`), or `null` for an `application/json` body, a range such as
 *   `application/` plus a star and `+json`, which is no type to send, a body of another kind, or none.
 * @remarks
 * A server that accepts only the type its spec names refuses `application/json` with 415 (ruling
 * M2-Q46, D79).
 */
export const resolveNamedJsonMediaType = ({
  requestEncoding,
  requestMediaType,
}: IMethodModel): string | null =>
  requestEncoding === RequestEncoding.json &&
  requestMediaType !== null &&
  toMediaTypeEssence(requestMediaType) !== jsonMediaType &&
  !toMediaTypeEssence(requestMediaType).includes('*')
    ? requestMediaType
    : null;

/**
 * Reads what a success response body is from the media type it is sent as (F14, F15; MB-1, MB-2,
 * MB-4).
 *
 * @param mediaType - the chosen media type, or `null` when the response has no body.
 * @param hasStreamingBlock - whether the method's config has a `streaming` block.
 * @returns `none` for no body, `json` for a JSON type, `sse` for `text/event-stream` with a
 *   `streaming` block and `binary` without one (MB-2), `jsonl` for a JSON Lines type with or without
 *   a block (MB-1), `text` for any other `text/*`, `binary` for anything else, wildcards such as
 *   the all-types range included (stainlex's reading, UNCONFIRMED). The event stream is matched before `text/*`.
 */
export const toResponseKind = (
  mediaType: string | null,
  hasStreamingBlock: boolean,
): ResponseKind => {
  if (mediaType === null) {
    return ResponseKind.none;
  }
  const essence = toMediaTypeEssence(mediaType);
  if (isJsonMediaType(essence)) {
    return ResponseKind.json;
  }
  if (essence === eventStreamMediaType) {
    return hasStreamingBlock ? ResponseKind.sse : ResponseKind.binary;
  }
  if (jsonLinesMediaTypes.includes(essence)) {
    return ResponseKind.jsonl;
  }
  return essence.startsWith(textMediaTypePrefix) ? ResponseKind.text : ResponseKind.binary;
};

/**
 * The `Accept` value that asks for a response of a spec's media type, in every target.
 *
 * @param mediaType - the success response's `content` key.
 * @returns the media type as the spec writes it, a JSON type without its `charset`, or any media type when the
 *   key is not a media type at all.
 * @remarks
 * A key that is not `type/subtype` would be sent as an invalid `Accept`: Prism 5.16.0 throws on it
 * (`content-type` `parse`, "invalid media type") and its process exits, failing every test after it
 * (task 138, three Cloudflare operations whose success `content` key is `string`). Any media type is
 * asked for instead, which Prism answers with the operation's content.
 *
 * JSON is always UTF-8, so its `charset` says nothing, and a JSON:API server must answer 406 to an `Accept` whose
 * every `application/vnd.api+json` has a parameter it does not know.
 */
export const toAcceptMediaType = (mediaType: string): string => {
  const essence = toMediaTypeEssence(mediaType);
  if (!mediaTypeEssencePattern.test(essence)) {
    return anyMediaType;
  }
  const parts = mediaType.split(';');
  const charsetIndex = parts.findIndex((part) => charsetParameterPattern.test(part));
  if (!isJsonMediaType(essence) || charsetIndex === -1) {
    return mediaType;
  }
  const beforeCharset = parts.slice(0, charsetIndex).join(';').trimEnd();
  return [beforeCharset, ...parts.slice(charsetIndex + 1)].join(';');
};

/**
 * Resolves the `Accept` of a method whose runtime would ask for `application/json` though the spec declares
 * another JSON type, or JSON Lines.
 *
 * @param method - the method.
 * @returns the `Accept` value (`toAcceptMediaType`), or `null` for an `application/json` response, a response of
 *   another kind, or none.
 * @remarks
 * A server that serves only the type its spec names refuses `application/json` with 406. Stainless's own
 * `Accept` for such a method is UNCONFIRMED.
 */
export const resolveNamedJsonAccept = ({
  responseKind,
  responseMediaType,
}: IMethodModel): string | null => {
  const isJson = responseKind === ResponseKind.json || responseKind === ResponseKind.jsonl;
  return isJson &&
    responseMediaType !== null &&
    toMediaTypeEssence(responseMediaType) !== jsonMediaType
    ? toAcceptMediaType(responseMediaType)
    : null;
};
