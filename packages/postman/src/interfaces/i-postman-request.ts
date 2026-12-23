import type { JsonValue } from '@stainlex/config';

import type { IPostmanAuth } from './i-postman-auth.js';
import type { IPostmanUrl } from './i-postman-url.js';

/** A request (v2.1 schema, `request`). */
export interface IPostmanRequest {
  /** The request's name, as the converter writes it. */
  name?: string;
  /** The URL, as text or in parts. */
  url?: IPostmanUrl | string;
  /** The auth; absent inherits from the parent. */
  auth?: IPostmanAuth | null;
  /** The HTTP method. */
  method?: string;
  /** The description: a plain string or a `{ content, type }` object. */
  description?: JsonValue;
  /** The headers, each `{ key, value, disabled, description }`. */
  header?: JsonValue;
  /** The body: `{ mode, raw, urlencoded, formdata, options, disabled }`. */
  body?: JsonValue;
  /** The proxy settings. */
  proxy?: JsonValue;
  /** The client certificate. */
  certificate?: JsonValue;
}
