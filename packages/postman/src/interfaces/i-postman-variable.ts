import type { JsonValue } from '@stainlex/config';

/**
 * One variable of a Postman collection, folder, item or URL (v2.1 schema, `variable`): also the shape of one entry of
 * an auth block's parameter list.
 */
export interface IPostmanVariable {
  /** The variable's ID. */
  id?: string;
  /** The name the `{{key}}` placeholder reads. */
  key?: string;
  /** The value; any JSON value, as the schema allows. */
  value?: JsonValue;
  /** The declared type of the value. */
  type?: 'string' | 'boolean' | 'any' | 'number';
  /** A human-readable name. */
  name?: string;
  /** The description: a plain string or a `{ content, type }` object. */
  description?: JsonValue;
  /** Whether Postman itself set it. */
  system?: boolean;
  /** Whether it is switched off. */
  disabled?: boolean;
}
