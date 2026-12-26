/** The string formats that JSON Schema defines, which the MCP server checks. Any other says nothing to a client. */
export const mcpStringFormats: ReadonlySet<string> = new Set([
  'date',
  'date-time',
  'email',
  'hostname',
  'ipv4',
  'ipv6',
  'time',
  'uri',
  'uuid',
]);
