/**
 * The code blocks of the Go README that call one of the SDK's own methods (F34, F23), each read
 * from a `readme.example_requests` slot.
 */
export enum GoReadmeBlock {
  /** The program under Usage: the client and the headline call (L README.md:47-72@0.116.0). */
  usage = 'usage',
  /** The client option and the per-request option under RequestOptions (L README.md:152-164). */
  requestOptions = 'requestOptions',
  /** The `.ListAutoPaging()` loop under Pagination (L README.md:174-184). */
  autoPaging = 'autoPaging',
  /** The page-by-page loop under Pagination (L README.md:189-200). */
  pageByPage = 'pageByPage',
  /** The `errors.As` handler under Errors (L README.md:211-225). */
  errors = 'errors',
  /** The context and per-retry timeouts under Timeouts (L README.md:237-249). */
  timeouts = 'timeouts',
  /** The client and per-request `WithMaxRetries` under Retries (L README.md:272-286). */
  retries = 'retries',
  /** The `WithResponseInto` call under Accessing raw response data (L README.md:293-310). */
  rawResponse = 'rawResponse',
}

/** The blocks whose calls end in request options (`GoReadmeOptionBlockService`). */
export type GoReadmeOptionBlock =
  | GoReadmeBlock.requestOptions
  | GoReadmeBlock.timeouts
  | GoReadmeBlock.retries
  | GoReadmeBlock.rawResponse;
