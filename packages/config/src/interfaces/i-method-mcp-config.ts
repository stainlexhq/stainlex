import type { IResourceMcpConfig } from './i-resource-mcp-config.js';

/**
 * The object form of `resources.<r>.methods.<m>.mcp` (F31): the resource's keys plus the tool's own
 * name and description. `false` in place of the object turns the method's tool off.
 */
export interface IMethodMcpConfig extends IResourceMcpConfig {
  /** Overrides the MCP tool name. Absent means the derived name. */
  readonly tool_name?: string;
  /** Overrides the MCP tool description. Absent means the endpoint's description. */
  readonly description?: string;
}
