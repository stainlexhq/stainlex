import type { JsonValue } from '../../src/interfaces/i-json-value';

/** The `args` of an `mcpHttpRequest` call. */
export interface IHttpRequestArguments {
  /** The headers, over the ones a client of the protocol sends. */
  headers?: Record<string, string>;
  /** The body, sent as JSON. */
  body?: JsonValue;
}
