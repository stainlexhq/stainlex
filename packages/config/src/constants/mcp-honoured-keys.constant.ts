/**
 * The MCP server's honoured keys (F31, D198), which `honouredKeys` includes and documents. Kept apart for the file's
 * size, as `pythonHonouredKeys` is.
 *
 * `McpServerKeyReportService` says what each key with no effect of its own does instead: the removed agentic-help tool,
 * Stainless hosting, and a release setting that differs from the SDK's. `instructions` and `oauth_resource_metadata`
 * are listed with the target's other options (`typescriptOptionHonouredKeys`), each by the task that wrote what it sets.
 */
export const mcpHonouredKeys: readonly string[] = [
  'targets.node.options.mcp_server',
  'targets.typescript.options.mcp_server',
  'targets.typescript.options.mcp_server.package_name',
  'targets.typescript.options.mcp_server.enable_code_tool',
  'targets.typescript.options.mcp_server.enable_docs_tool',
  'targets.typescript.options.mcp_server.enable_get_agentic_help_tool',
  'targets.typescript.options.mcp_server.generate_cloudflare_worker',
  'targets.typescript.options.mcp_server.code_exec_permissions',
  'targets.typescript.options.mcp_server.code_exec_permissions.allow_http_gets',
  'targets.typescript.options.mcp_server.code_exec_permissions.allowed_methods',
  'targets.typescript.options.mcp_server.code_exec_permissions.blocked_methods',
  'targets.typescript.options.mcp_server.oauth_authorization_flow',
  'targets.typescript.options.mcp_server.oauth_authorization_flow.token_url',
  'targets.typescript.options.mcp_server.oauth_authorization_flow.authorization_url',
  'targets.typescript.options.mcp_server.oauth_authorization_flow.scopes',
  'targets.typescript.options.mcp_server.host.stainless',
  'targets.typescript.options.mcp_server.publish.docker',
  'targets.typescript.options.mcp_server.publish.docker.image_name',
  'targets.typescript.options.mcp_server.publish.docker.registry',
  'targets.typescript.options.mcp_server.publish.docker.release_environment',
  'targets.typescript.options.mcp_server.publish.github.release_assets',
  'targets.typescript.options.mcp_server.publish.release.branch',
  'targets.typescript.options.mcp_server.publish.release.prerelease',
  'resources.*.mcp',
  'resources.*.mcp.tags',
  'resources.*.methods.*.mcp',
  'resources.*.methods.*.mcp.tags',
  'resources.*.methods.*.mcp.tool_name',
  'resources.*.methods.*.mcp.description',
];
