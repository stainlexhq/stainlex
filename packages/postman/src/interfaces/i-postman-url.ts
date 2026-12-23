import type { JsonValue } from '@stainlex/config';

import type { IPostmanVariable } from './i-postman-variable.js';

/**
 * A request's URL (v2.1 schema, `url`), as the converter and the Postman API write it: broken into parts, with `raw`
 * the whole.
 */
export interface IPostmanUrl {
  /** The whole URL as text. */
  raw?: string;
  /** The scheme, without `://`. */
  protocol?: string;
  /** The host, whole or split on dots. */
  host?: string | string[];
  /** The path segments, each a string or a `{ type, value }` object. */
  path?: JsonValue;
  /** The port. */
  port?: string;
  /** The query parameters, each `{ key, value, disabled, description }`. */
  query?: JsonValue;
  /** The fragment. */
  hash?: string;
  /** The values of `:name` path variables. */
  variable?: IPostmanVariable[];
}
