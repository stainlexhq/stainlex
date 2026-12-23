import type { JsonValue } from '@stainlex/config';

import type { IPostmanRequest } from './i-postman-request.js';

/** A saved response, an example of a request (v2.1 schema, `response`). */
export interface IPostmanResponse {
  /** The response's ID. */
  id?: string;
  /** The example's name. */
  name?: string;
  /** The request the example answers. */
  originalRequest?: IPostmanRequest;
  /** The status text. */
  status?: string;
  /** The status code. */
  code?: number;
  /** The headers, each `{ key, value }`. */
  header?: JsonValue;
  /** The cookies. */
  cookie?: JsonValue;
  /** The body as text. */
  body?: string;
  /** The response time in milliseconds. */
  responseTime?: JsonValue;
  /** The timings of the exchange. */
  timings?: JsonValue;
  /** The language Postman previews the body in. */
  _postman_previewlanguage?: string;
}
