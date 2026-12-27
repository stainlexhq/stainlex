/**
 * The MCP tool annotations `stainlex mcp` derives from a tool's highest exposed effect (M11 design v2 §4).
 */
export interface IMcpToolAnnotations {
  /** The highest exposed effect is `read`: the tool changes nothing but caches. */
  readOnlyHint: boolean;
  /** The highest exposed effect is `write` or `remote`. */
  destructiveHint: boolean;
  /** The highest exposed effect is `remote`: the tool may reach the network. */
  openWorldHint: boolean;
}
