import type { TypeReference } from '@stainlex/sdk-model';

/**
 * One thing a server responds with, as `decls.http` shows it (F45, M20 task 1572).
 */
export interface IHttpResponseRow {
  /** What is written of its type: `Account`, `stream of Event`, `file`. */
  typeText: string;
  /** The type whose fields it shows, or `null` for a body that has none, such as a file. */
  type: TypeReference | null;
  /** Its status as the spec has it; `undefined` when the spec declares none. */
  status: string | undefined;
  /** The media type it is sent as; `undefined` for a response without a body, or when it is not known. */
  mediaType: string | undefined;
  /** The other media types it may be sent as; `undefined` when there is none. */
  otherMediaTypes: string[] | undefined;
  /** Its description, when only that says what the response is. */
  docstring?: string;
}
