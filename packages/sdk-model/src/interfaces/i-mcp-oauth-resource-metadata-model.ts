/**
 * The OAuth protected-resource metadata the MCP server advertises over Streamable HTTP, from
 * `mcp_server.oauth_resource_metadata` (F31).
 */
export interface IMcpOAuthResourceMetadataModel {
  /** The advertised authorization servers, in config order; empty when the key is left out. */
  authorizationServers: readonly string[];
  /** The advertised scopes, in config order, or `null` when the key is not set. */
  scopesSupported: readonly string[] | null;
}
