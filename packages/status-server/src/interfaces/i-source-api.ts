import type { ImportSource } from '../enums/import-source.enum.js';

/** How the API of a service is called that a page is imported from (F50, task 1906). There is one constant for each. */
export interface ISourceApi {
  source: ImportSource;
  /** The one host that an import from it calls, and what every path begins with. */
  baseUrl: string;
  userAgent: string;
  /** Makes the value of the `authorization` header, the only place the key goes to. */
  toAuthorization: (apiKey: string) => string;
  /** From one request to the next. */
  intervalMs: number;
  /** How long an answer may take. It is shorter than a lease. */
  timeoutMs: number;
  /** The statuses that mean too many requests. */
  busyStatuses: readonly number[];
  /** After too many requests, when the answer does not say for how long. */
  busyWaitMs: number;
  /** After no answer, or a failure of the server. */
  failureWaitMs: number;
  /** How often one thing is asked for before the import stops. */
  triesAtMost: number;
  /** The most rows it gives at once. */
  pageSize: number;
}
