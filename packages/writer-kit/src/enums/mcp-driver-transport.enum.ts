/**
 * The transport an MCP conformance driver starts the generated server with (M9 762): standard
 * input and output, or HTTP (`--transport=http`). Each is a run variant of the driver.
 */
export enum McpDriverTransport {
  stdio = 'stdio',
  http = 'http',
}
