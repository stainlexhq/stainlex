import type { IMcpTool } from './i-mcp-tool';

/** The answer to `tools/list`. */
export interface IMcpToolList {
  /** The tools, in the server's order. */
  tools: IMcpTool[];
}
