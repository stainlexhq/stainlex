/**
 * The honoured `mcp` keys of a resource and of a method (F31), which `honouredKeys` includes and documents. Kept apart
 * for the file's size, as `pythonHonouredKeys` is.
 */
export const mcpHonouredKeys: readonly string[] = [
  'resources.*.mcp',
  'resources.*.mcp.tags',
  'resources.*.methods.*.mcp',
  'resources.*.methods.*.mcp.tags',
  'resources.*.methods.*.mcp.tool_name',
  'resources.*.methods.*.mcp.description',
];
