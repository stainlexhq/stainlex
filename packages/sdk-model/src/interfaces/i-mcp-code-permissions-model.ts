/**
 * Which SDK methods the MCP code tool may call, from `mcp_server.code_exec_permissions` (F31;
 * `docs/mcp/permissions`).
 */
export interface IMcpCodePermissionsModel {
  /** `allow_http_gets`, or `null` when not set. */
  isHttpGetAllowed: boolean | null;
  /**
   * `allowed_methods`: regular expressions a method must match, tested with `RegExp.test`, or `null`
   * when not set, which allows every method.
   */
  allowedMethodPatterns: readonly string[] | null;
  /** `blocked_methods`: regular expressions applied after the allows; empty when not set. */
  blockedMethodPatterns: readonly string[];
}
