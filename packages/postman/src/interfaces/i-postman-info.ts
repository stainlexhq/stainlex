import type { JsonValue } from '@stainlex/config';

/** The `info` block of a collection (v2.1 schema, `info`). */
export interface IPostmanInfo {
  /** The collection's ID. */
  _postman_id?: string;
  /** The collection's name. */
  name: string;
  /** The description: a plain string or a `{ content, type }` object. */
  description?: JsonValue;
  /** The version: a string or `{ major, minor, patch }`. */
  version?: JsonValue;
  /** The URL of the schema the file follows. */
  schema: string;
}
