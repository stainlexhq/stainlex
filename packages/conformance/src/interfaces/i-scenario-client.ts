import type { JsonValue } from '@stainlex/config';

/**
 * How a scenario constructs its client.
 */
export interface IScenarioClient {
  /**
   * Constructor options by config spelling: an option under `client_settings.opts`, or a neutral
   * built-in name (`api_key`, `max_retries`, `base_url`, `idempotency_key`).
   */
  options?: Record<string, JsonValue>;
  /** The child's environment, exactly; nothing else from the parent reaches it. */
  env?: Record<string, string>;
  /**
   * The driver builds the client with a logger that records every line, and reports them as
   * `IDriverReport.logs`, for `expect.logs` (F18 contract 8). The log level is the client's own,
   * which the neutral option `log_level` sets.
   */
  captureLogs?: true;
  /**
   * The driver makes its runtime browser-like before it builds the client: a `window` holding a
   * `document`, and a `navigator`, so a browser guard throws there (F21 acceptance 6, M2c task 117).
   * Unconfirmed name.
   */
  browserLike?: true;
  /**
   * The generated MCP server's command line besides the transport, such as `--tools=all` (F31, M9 task 762). Only
   * a scenario of the `mcp` row has one.
   */
  mcpServerOptions?: string[];
}
