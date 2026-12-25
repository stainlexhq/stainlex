/** One entry of the generated MCP server's `mcpMethods` table: its `McpMethod` (`methods-resolver.ts`, F31). */
export interface IMcpMethodEntry {
  /** How submitted code calls it: `client.users.messages.list`. */
  callName: string;
  /** Its dotted name: `users.messages.list`. */
  name: string;
  /** Its HTTP method, in lower case. */
  httpMethod: string;
  /** Its path template. */
  httpPath: string;
  /** `false` for a method `mcp: false` hides, and for a WebSocket method. */
  isExposed: boolean;
}
