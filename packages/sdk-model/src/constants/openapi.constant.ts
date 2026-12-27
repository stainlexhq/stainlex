import { HttpMethod } from '../enums/http-method.enum.js';
import { ParameterLocation } from '../enums/parameter-location.enum.js';

/** A success status key: a `2xx` code or the `2XX` range. */
const successStatusPattern = /^2(?:\d\d|XX)$/;

/**
 * Chooses an operation's success status: the first `2xx` code or `2XX` range in code-unit order.
 * The one rule the SDK model and the extension scan choose the success response by.
 *
 * @param statuses - the keys of the operation's `responses`.
 * @returns the status, or `undefined` when none is a success.
 */
export const findSuccessStatus = (statuses: readonly string[]): string | undefined =>
  statuses
    .filter((status) => successStatusPattern.test(status))
    .sort()
    .at(0);

/** An error status key: a `4xx` or `5xx` code, or either range. */
const errorStatusPattern = /^[45](?:\d\d|XX)$/i;

/**
 * Lists an operation's error statuses: its `4xx` and `5xx` codes and ranges, and `default` when another status is the
 * success. A `default` alone is not known to be an error.
 *
 * @param statuses - the keys of the operation's `responses`.
 * @returns the error statuses, in the order given.
 */
export const listErrorStatuses = (statuses: readonly string[]): string[] =>
  statuses.filter(
    (status) =>
      errorStatusPattern.test(status) ||
      (status === 'default' && findSuccessStatus(statuses) !== undefined),
  );

/**
 * Whether an operation's `default` response is the only sign of what a call answers with: no other status is a success,
 * so it may be the success, an error, or both.
 *
 * @param statuses - the keys of the operation's `responses`.
 * @returns `true` when it is.
 */
const isDefaultUndecided = (statuses: readonly string[]): boolean =>
  statuses.includes('default') && findSuccessStatus(statuses) === undefined;

/** A success or redirect status key: a `2xx` or `3xx` code, or either range. */
const answerStatusPattern = /^[23](?:\d\d|XX)$/i;

/**
 * Lists the statuses an operation answers with beside its success and its errors: every further `2xx`, every `3xx`, and
 * a `default` that may be the success.
 *
 * @param statuses - the keys of the operation's `responses`.
 * @returns the statuses, in the order given.
 */
export const listOtherStatuses = (statuses: readonly string[]): string[] => {
  const successStatus = findSuccessStatus(statuses);
  return statuses.filter(
    (status) =>
      (answerStatusPattern.test(status) && status !== successStatus) ||
      (status === 'default' && isDefaultUndecided(statuses)),
  );
};

/**
 * Whether an operation's declared statuses include one a server answers with success: a `2xx` code,
 * the `2XX` range (`findSuccessStatus`), or `default`, which may be one (T16).
 *
 * @param statuses - the keys of the operation's `responses`.
 * @returns `true` when one is a success or `default`.
 */
export const declaresSuccessResponse = (statuses: readonly string[]): boolean =>
  statuses.includes('default') || findSuccessStatus(statuses) !== undefined;

/**
 * The HTTP methods whose request carries no body: `fetch` refuses to send one ("Request with GET/HEAD
 * method cannot have body."), so a `requestBody` on such an operation is ignored (T14). Stainless's
 * handling is UNCONFIRMED beyond the Warning `Method/RequestBodyNotSupported`, which names a GET.
 */
export const bodilessHttpMethods: readonly HttpMethod[] = [HttpMethod.get, HttpMethod.head];

/** The JSON media type: the one a body is sent as when an operation offers it. */
export const jsonMediaType = 'application/json';

/** The structured-syntax suffix that marks a media type as JSON (RFC 6839), such as `+json`. */
const jsonSuffix = '+json';

/**
 * Reduces a media type to its essence: the type and subtype, lowercased, with any parameters after
 * `;` dropped (RFC 9110 §8.3.1).
 *
 * @param mediaType - a `content` key, for example `Application/JSON; charset=utf-8`.
 * @returns the essence, for example `application/json`.
 */
export const toMediaTypeEssence = (mediaType: string): string =>
  (mediaType.split(';')[0] ?? '').trim().toLowerCase();

/**
 * Whether a body of this media type is JSON: its essence is `application/json`, or its subtype ends
 * in `+json` (`application/vnd.api+json`, `application/problem+json`).
 *
 * @param mediaType - a `content` key, for example `application/vnd.api+json; charset=UTF-8`.
 * @returns `true` for JSON. Case is ignored and parameters after `;` are dropped (RFC 9110 §8.3.1),
 *   so `Application/JSON; charset=utf-8` is JSON; `application/x-jsonl` and `application/jsonp`
 *   are not.
 * @remarks
 * The one test every stage uses to tell a JSON body from any other (design §3C), so the SDK model
 * and the writers never disagree on what JSON is.
 */
export const isJsonMediaType = (mediaType: string): boolean => {
  const essence = toMediaTypeEssence(mediaType);
  const [type, subtype = ''] = essence.split('/');
  return essence === jsonMediaType || (type !== '' && subtype.endsWith(jsonSuffix));
};

/**
 * The location each OpenAPI `in` value names, for a parameter and for an `apiKey` security scheme.
 *
 * @remarks
 * `body` has no `in` value: it is the SDK model's own location for a request-body property.
 */
export const parameterLocationByIn: ReadonlyMap<string, ParameterLocation> = new Map([
  ['path', ParameterLocation.path],
  ['query', ParameterLocation.query],
  ['header', ParameterLocation.header],
  ['cookie', ParameterLocation.cookie],
]);
