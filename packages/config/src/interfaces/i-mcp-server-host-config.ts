/**
 * `targets.typescript.options.mcp_server.host` (F31): deprecated and schema-only ([SCH]). It published
 * the server to Stainless hosting, which a dashboard toggle replaced; stainlex hosts nothing (P8).
 */
export interface IMcpServerHostConfig {
  /** Deprecated: published the server to Stainless hosting. */
  readonly stainless?: boolean;
}
