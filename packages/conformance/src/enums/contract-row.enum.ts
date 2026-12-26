/**
 * The folder a scenario sits in: one of the twelve F20 contract rows, the generated MCP server's, or the harness's own checks.
 *
 * @remarks
 * A scenario lives at `scenarios/<row>/<id>.yml`, and the loader refuses a folder that is not one of
 * these values. The coverage audit counts every row but `harness`.
 */
export enum ContractRow {
  /** Client construction and its options. */
  client = 'client',
  /** Credentials and how they reach the request. */
  authentication = 'authentication',
  /** Retry counts, backoff and the retry headers. */
  retries = 'retries',
  /** Request and connection time limits. */
  timeouts = 'timeouts',
  /** Idempotency keys. */
  idempotency = 'idempotency',
  /** Paginated lists. */
  pagination = 'pagination',
  /** Streamed responses. */
  streaming = 'streaming',
  /** File and multipart uploads. */
  uploads = 'uploads',
  /** Error classes and their fields. */
  errors = 'errors',
  /** Webhook verification and parsing. */
  webhooks = 'webhooks',
  /** Raw requests and other ways around the typed surface. */
  escapeHatches = 'escapeHatches',
  /** How arguments are written into the path, query and body. */
  serialisation = 'serialisation',
  /** The generated MCP server: its tools, permissions and transports (F31). Only the `mcp` target runs it. */
  mcp = 'mcp',
  /** The harness's own checks, not counted by the coverage audit. */
  harness = 'harness',
}
