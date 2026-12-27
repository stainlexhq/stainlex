import type { IJsonObject } from '@stainlex/config';

/**
 * The part of a pagination scheme that depends on its page type: which type it is, and the request
 * and response fields only that type has (F13).
 */
export interface IFernPaginationShape {
  /** The F13 page type: `cursor`, `cursor_url`, `offset` or `page_number`. */
  type: string;
  /** The request fields, by wire name, each with its purpose. */
  request: IJsonObject;
  /** The response fields particular to the type, by wire name, each with its purpose. */
  response: IJsonObject;
}
