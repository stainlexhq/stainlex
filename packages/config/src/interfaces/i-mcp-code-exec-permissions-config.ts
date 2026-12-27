/**
 * `targets.typescript.options.mcp_server.code_exec_permissions` (F31): which SDK methods the code tool
 * may call (`docs/mcp/permissions`; UNCONFIRMED in the config reference).
 */
export interface IMcpCodeExecPermissionsConfig {
  /** Allows every GET-backed method. */
  readonly allow_http_gets?: boolean;
  /** Regular expressions of the methods to allow. Absent allows every method. */
  readonly allowed_methods?: readonly string[];
  /** Regular expressions of the methods to block, applied after the allows. */
  readonly blocked_methods?: readonly string[];
}
