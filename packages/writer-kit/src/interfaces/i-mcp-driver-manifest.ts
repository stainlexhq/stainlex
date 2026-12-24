import type { McpDriverTransport } from '../enums/mcp-driver-transport.enum.js';
import type { IConformanceMethodName } from './i-conformance-method-name.js';

/**
 * What the MCP conformance driver needs to start the generated server and call its tools (M8 design
 * appendix 1 §E, M9 762).
 *
 * @remarks
 * The `mcp` driver writes it from its own `files(model)`, never into customer output (D177).
 */
export interface IMcpDriverManifest {
  /** The argv that starts the built server, relative to the fixture root. */
  serverCommand: string[];
  /** The transport the server is started with. */
  transport: McpDriverTransport;
  /** The code tool's name, `execute` as observed in the Stainless server. */
  codeToolName: string;
  /** The docs tool's name, `search_docs` as observed in the Stainless server. */
  docsToolName: string;
  /** The methods the server exposes, in the model's order. */
  methods: IConformanceMethodName[];
}
