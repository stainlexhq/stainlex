import type { BaseStainlexClient } from '../client';
import { APIUserAbortError } from '../core/error';
// @stainlex-slot pageImport
import type { AbstractPage } from '../core/pagination';
// @stainlex-slot-end
import { Stream } from '../core/streaming';
import { requestIDHeader } from './headers';
import type { FinalRequestOptions } from './request-options';
import { writeRequestDetails } from './utils/log';

/**
 * What a sent request produced: its response, body unread, the options it was sent with, the
 * controller that aborts it, and what its log lines share: the attempt's log ID, the ID of the call's
 * first attempt when it was a retry, and when it was sent.
 */
export type APIResponseProps = {
  response: Response;
  options: FinalRequestOptions;
  controller: AbortController;
  requestLogID: string;
  retryOfRequestLogID: string | undefined;
  startTime: number;
};

/**
 * A parsed body with the request ID the response carried, as `_request_id`. Arrays, raw responses and
 * pages are left as they are.
 */
export type WithRequestID<T> =
  T extends object ?
    // @stainlex-slot pageExclusion
    T extends readonly unknown[] | Response | AbstractPage<unknown> ?
      // @stainlex-slot-end
      T
    : T & { _request_id?: string | null }
  : T;

/**
 * Reads a sent request's response body, deciding in the reference order (stream, 204, binary;
 * AN-M2b 7). A request sent with `stream` gives a `Stream` over the response (of `__streamClass` when
 * set), its body left unread until the stream is iterated. A 204 gives nothing. A request sent with
 * `__binaryResponse` gives the `Response` itself, its body never read, so the caller decides whether
 * to buffer it or stream it (F15 contract 6). Otherwise: nothing for an empty JSON body, the parsed
 * value (with its request ID) for JSON, else the text.
 *
 * The caller's signal stays linked to the request while the body is read, so an abort then surfaces as
 * `APIUserAbortError` rather than as a failed read.
 *
 * A body that is read is followed by the debug line `[<id>] response parsed`, as in the reference
 * SDK (AN 0.85.0 `src/internal/parse.ts:63-72`, which hypeman-ts `22f83f9d` `tests/index.test.ts`
 * pins), with the status and duration. Unlike the reference it prints neither the body nor the URL,
 * which the debug line of the response already carries redacted, so a credential in either cannot
 * reach the log from here.
 */
export async function defaultParseResponse<T>(
  client: BaseStainlexClient,
  props: APIResponseProps,
): Promise<WithRequestID<T>> {
  if (props.options.stream === true) {
    // Whoever sets `stream: true` declares the method's value a `Stream`; the types cannot say so.
    const streamClass = props.options.__streamClass ?? Stream;
    return streamClass.fromSSEResponse(props.response, props.controller) as WithRequestID<T>;
  }
  if (props.options.__binaryResponse === true && props.response.status !== 204) {
    // Whoever sets `__binaryResponse` declares the method's value a `Response`.
    return props.response as WithRequestID<T>;
  }
  let body: WithRequestID<T>;
  try {
    body = await readBody<T>(props.response);
  } catch (error) {
    if (props.options.signal?.aborted === true) {
      throw new APIUserAbortError();
    }
    throw error;
  }
  const { requestLogID, retryOfRequestLogID, response, startTime } = props;
  writeRequestDetails(
    client,
    `[${requestLogID}] response parsed`,
    { retryOfRequestLogID, status: response.status, durationMs: Date.now() - startTime },
    { headers: [], queries: [] },
  );
  return body;
}

/** Reads one response body as `defaultParseResponse` describes. */
async function readBody<T>(response: Response): Promise<WithRequestID<T>> {
  if (response.status === 204) {
    return undefined as WithRequestID<T>;
  }
  const contentType = response.headers.get('content-type') ?? '';
  if (!/application\/(.*\+)?json/.test(contentType)) {
    return (await response.text()) as WithRequestID<T>;
  }
  if (response.headers.get('content-length') === '0') {
    return undefined as WithRequestID<T>;
  }
  const text = await response.text();
  if (text === '') {
    return undefined as WithRequestID<T>;
  }
  const json: unknown = JSON.parse(text);
  return addRequestID(json as T, response);
}

/**
 * Records the request's ID on a parsed object, as `_request_id`, read from the response's request-ID
 * header. The property is not enumerable, so it shows in neither a spread nor `JSON.stringify`.
 * Arrays and anything that is not an object are returned untouched.
 */
export function addRequestID<T>(value: T, response: Response): WithRequestID<T> {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const requestID = response.headers.get(requestIDHeader);
    Object.defineProperty(value, '_request_id', { value: requestID, enumerable: false });
  }
  return value as WithRequestID<T>;
}
