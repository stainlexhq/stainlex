import type { IJsonObject } from './i-json-value';
import type { IScenarioCall } from './i-scenario-call';

/**
 * The input file the driver reads from `argv[2]`: one scenario's client and calls.
 *
 * @remarks
 * Mirrors `IDriverInput` in `@stainlex/conformance` (see `i-json-value.ts`). Names are neutral (D77);
 * the driver maps them through the name map.
 */
export interface IDriverInput {
  /** The scripted server's origin, `http://127.0.0.1:<port>`, that fixture hosts are rewritten to. */
  serverOrigin: string;
  /** The host suffix of a fixture origin, `.conformance.invalid` (D70). */
  fixtureHostSuffix: string;
  /** The client options by neutral name. */
  clientOptions: IJsonObject;
  /** The calls, run in order. */
  calls: IScenarioCall[];
  /** Whether the client's log lines are recorded, by a logger the driver passes it. */
  captureLogs?: true;
  /**
   * Whether the driver makes its runtime browser-like before it builds the client: the scenario
   * client's `browserLike` (M2c task 117).
   */
  browserLike?: true;
  /** The MCP server's command line besides the transport; only the `mcp` driver reads it. */
  mcpServerOptions?: string[];
}
