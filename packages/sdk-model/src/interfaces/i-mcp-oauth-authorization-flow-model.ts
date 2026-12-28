/**
 * The OAuth endpoints of a pre-registered app, from `mcp_server.oauth_authorization_flow` (F31;
 * UNCONFIRMED in the config reference).
 */
export interface IMcpOAuthAuthorizationFlowModel {
  /** The token endpoint, or `null` when not set. */
  tokenUrl: string | null;
  /** The authorization endpoint, or `null` when not set. */
  authorizationUrl: string | null;
  /** The scopes requested, in config order; empty when not set. */
  scopes: readonly string[];
}
