import type { IHttpRequester } from '@stainlex/monitor';
import type { IClock } from '@stainlex/writer-kit';

import type { JsonValue } from './i-json-value.js';
import type { ISourceApi } from './i-source-api.js';

/** Waits, but no longer than until the signal ends it. */
export type Pause = (durationMs: number, signal: AbortSignal) => Promise<void>;

/** What a `SourceApiClient` works with. */
export interface ISourceApiClientParts {
  /** The service it asks: its host, its header and its waits. */
  api: ISourceApi;
  /** Makes the calls. */
  httpRequester: IHttpRequester;
  /** The only source of now. */
  clock: IClock;
  /** Waits between the calls. */
  pause: Pause;
  /** The API key, of that service. */
  apiKey: string;
  /** Stops it. */
  signal: AbortSignal;
  /** Is called before every request, which it can prevent by rejecting, and again and again while it waits long for the next. */
  beforeRequest: () => Promise<void>;
}

/** An answer of a service that is neither a refused key nor a trouble that passes. */
export interface ISourceAnswer {
  /** The HTTP status, such as 200 or 404. */
  status: number;
  /** The body. */
  document: JsonValue;
  /** Of a page of a list with rows: what the next reading has to know of it to see that the list goes on. */
  lastIds?: string;
}
