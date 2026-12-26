import type { IConformanceMethodName } from './i-conformance-method-name.js';

/**
 * What the MCP conformance driver needs to start the generated server and call its tools (M8 design
 * appendix 1 §E, M9 762).
 *
 * @remarks
 * The `mcp` driver writes it from its own `files(model)`, never into customer output (D177). The transport is not
 * in it: it is the run variant, and one built server serves both.
 */
export interface IMcpDriverManifest {
  /** The compiled server's entry point, relative to the fixture root. */
  serverEntryPath: string;
  /** The environment variable the server reads the API's base URL from, such as `ACME_BASE_URL`. */
  baseUrlVariable: string;
  /** The code tool's name, `execute` as observed in the Stainless server. */
  codeToolName: string;
  /** The SDK's methods, by neutral name, for the code a scenario call becomes. */
  methods: IConformanceMethodName[];
}
