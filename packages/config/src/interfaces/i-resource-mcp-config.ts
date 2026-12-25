/**
 * The object form of `resources.<r>.mcp` (F31): the MCP tool settings every method of the resource
 * and of its sub-resources inherits. `false` in place of the object turns the resource's tools off.
 */
export interface IResourceMcpConfig {
  /** The tags end users can filter the MCP tools by. */
  readonly tags?: readonly string[];
}
