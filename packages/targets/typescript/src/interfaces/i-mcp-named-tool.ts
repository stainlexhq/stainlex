/** An exposed method whose config gives it an MCP tool name (F31, M9 task 760). */
export interface IMcpNamedTool {
  /** The method's config key, or `null` for one only the spec declares. */
  configKeyPath: string | null;
  /** Its dotted config name, for example `accounts.cards.list`. */
  name: string;
  /** Its `mcp.tool_name`. */
  toolName: string;
}
