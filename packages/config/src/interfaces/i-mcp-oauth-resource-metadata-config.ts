/**
 * `targets.typescript.options.mcp_server.oauth_resource_metadata` (F31): the OAuth protected-resource
 * metadata the generated server advertises to clients over Streamable HTTP.
 */
export interface IMcpOAuthResourceMetadataConfig {
  /** The authorization servers advertised to clients; required in the block by the reference. */
  readonly authorization_servers?: readonly string[];
  /** The scopes advertised to clients. */
  readonly scopes_supported?: readonly string[];
}
