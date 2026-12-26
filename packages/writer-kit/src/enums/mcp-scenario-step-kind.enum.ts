/**
 * What one MCP conformance scenario step asks of the generated server (M9 design 2 §1, S-5): list its
 * tools, or call one.
 */
export enum McpScenarioStepKind {
  listTools = 'listTools',
  callTool = 'callTool',
}
