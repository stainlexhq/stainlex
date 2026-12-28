/**
 * `targets.typescript.options.mcp_server.oauth_authorization_flow` (F31): the OAuth endpoints of a
 * pre-registered app (`docs/mcp/oauth`; UNCONFIRMED in the config reference).
 */
export interface IMcpOAuthAuthorizationFlowConfig {
  /** The token endpoint. */
  readonly token_url?: string;
  /** The authorization endpoint. */
  readonly authorization_url?: string;
  /** The scopes requested. */
  readonly scopes?: readonly string[];
}
