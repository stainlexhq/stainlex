import type { IMcpResourceExposureModel } from './i-mcp-resource-exposure-model.js';

/**
 * Whether a method becomes an MCP tool, its tags and its per-tool overrides, from
 * `resources.<r>.methods.<m>.mcp` over its resource's exposure (F31, D171, M8 task 708).
 */
export interface IMcpExposureModel extends IMcpResourceExposureModel {
  /** `mcp.tool_name`, or `null` for the derived name. */
  toolName: string | null;
  /** `mcp.description`, or `null` for the endpoint's description. */
  description: string | null;
}
