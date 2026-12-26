/**
 * The generated MCP server's `configuredPermissions`: its `MethodPermissions` (`methods-resolver.ts`, F31), with each
 * key the config does not set left out.
 */
export interface IMcpMethodPermissions {
  /** `code_exec_permissions.allow_http_gets`. */
  allowHttpGets?: boolean;
  /** `code_exec_permissions.allowed_methods`. */
  allowedMethods?: readonly string[];
  /** `code_exec_permissions.blocked_methods`. */
  blockedMethods?: readonly string[];
}
