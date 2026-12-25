/**
 * The transport an MCP conformance driver starts the generated server with (M9 762): standard
 * input and output, or HTTP (`--transport=http`).
 */
export enum McpDriverTransport {
  stdio = 'stdio',
  http = 'http',
}
