import type { IMcpToolList } from './i-mcp-tool-list';
import type { IMcpToolRequest } from './i-mcp-tool-request';
import type { IMcpToolResult } from './i-mcp-tool-result';
import type { IMcpTransport } from './i-mcp-transport';

/** The MCP SDK's `Client`, as far as the driver uses it. */
export interface IMcpClient {
  /** Starts the transport and shakes hands with the server. */
  connect(transport: IMcpTransport): Promise<void>;
  /** Asks for the tools. */
  listTools(): Promise<IMcpToolList>;
  /** Calls one tool. */
  callTool(request: IMcpToolRequest): Promise<IMcpToolResult>;
  /** Closes the transport, which ends a stdio server. */
  close(): Promise<void>;
}
