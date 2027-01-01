import type { IHttpRequester } from '@stainlex/monitor';
import type { IClock } from '@stainlex/writer-kit';

import type { JsonValue } from './i-json-value.js';

/** Waits, but no longer than until the signal ends it. */
export type Pause = (durationMs: number, signal: AbortSignal) => Promise<void>;

/** What a `StatuspageClient` works with. */
export interface IStatuspageClientParts {
  /** Makes the calls. */
  httpRequester: IHttpRequester;
  /** The only source of now. */
  clock: IClock;
  /** Waits between the calls. */
  pause: Pause;
  /** The API key. */
  apiKey: string;
  /** Stops it. */
  signal: AbortSignal;
  /** Is called before every request, which it can prevent by rejecting. */
  beforeRequest: () => Promise<void>;
}

/** An answer of Statuspage that is neither a refused key nor a trouble that passes. */
export interface IStatuspageAnswer {
  /** The HTTP status, such as 200 or 404. */
  status: number;
  /** The body. */
  document: JsonValue;
}
