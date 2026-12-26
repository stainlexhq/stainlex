import type { TypeReference } from '@stainlex/sdk-model';

/**
 * One thing a server responds with, as `decls.http` shows it (F45, M20 task 1572).
 */
export interface IHttpResponseRow {
  /** What is written of its type: `Account`, `stream of Event`, `file`. */
  typeText: string;
  /** The type whose fields it shows, or `null` for a body that has none, such as a file. */
  type: TypeReference | null;
}
