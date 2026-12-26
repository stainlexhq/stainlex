import type { JsonValue } from '@stainlex/config';

import type { IExpectedError } from './i-expected-error.js';
import type { IExpectedResponse } from './i-expected-response.js';
import type { IValueMatcher } from './i-value-matcher.js';

/**
 * What one call must end in.
 */
export interface IScenarioOutcome {
  /** Deep-equal JSON: the data, the item array, one item array per page, or `data`, by mode. */
  result?: JsonValue;
  /** The matcher of a result that is a text, for one too long to write out, such as an MCP tool's answer (F31). */
  resultText?: IValueMatcher;
  /** The error the call ends in. */
  error?: IExpectedError;
  /** The raw response; only for a `withResponse` or `mcpHttpRequest` call. */
  response?: IExpectedResponse;
  /** One outcome per run; exactly when the call is `concurrent`, with `concurrency` entries. */
  runs?: IScenarioOutcome[];
  /**
   * The SDK has no such target: its name map does not list it. Alone in its outcome; a reported
   * `missing` fails every expectation without it.
   */
  missing?: true;
}
