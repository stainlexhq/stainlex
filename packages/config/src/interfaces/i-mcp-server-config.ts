import type { IMcpCodeExecPermissionsConfig } from './i-mcp-code-exec-permissions-config.js';
import type { IMcpOAuthAuthorizationFlowConfig } from './i-mcp-oauth-authorization-flow-config.js';
import type { IMcpOAuthResourceMetadataConfig } from './i-mcp-oauth-resource-metadata-config.js';
import type { IMcpServerHostConfig } from './i-mcp-server-host-config.js';
import type { IMcpServerPublishConfig } from './i-mcp-server-publish-config.js';

/**
 * The object form of `targets.typescript.options.mcp_server` (F31): the MCP server package generated
 * under `packages/mcp-server` of the TypeScript SDK.
 *
 * @remarks
 * The schema already validates every key (`targets-config.schema.ts`); this interface only types
 * them, in the config's snake_case. Defaults are the SDK model's (task 706), cited from
 * `wiki/03-stainless-reference/targets/mcp.md`. `targets.node.options.mcp_server` has the same shape.
 */
export interface IMcpServerConfig {
  /** The npm name of the server package. Absent means `<typescript package_name>-mcp`. */
  readonly package_name?: string;
  /** Whether the code-execution tool is generated. Absent means `true` ([SCH]). */
  readonly enable_code_tool?: boolean;
  /** Whether the SDK docs-search tool is generated. Absent means `true` ([SCH]). */
  readonly enable_docs_tool?: boolean;
  /** Deprecated and schema-only: the get-agentic-help tool was removed from generation. */
  readonly enable_get_agentic_help_tool?: boolean;
  /**
   * Deprecated and without effect. Public configs set it; no Stainless source documents it, so its schema is the
   * F31 key set's (`mcpStainlexKeys`), not the Stainless schema's.
   */
  readonly enable_all_resources?: boolean;
  /** Whether a deployable Cloudflare Worker serving a remote MCP server is emitted. */
  readonly generate_cloudflare_worker?: boolean;
  /** The text sent to clients when the server initialises. */
  readonly instructions?: string;
  /** The OAuth metadata advertised to clients over Streamable HTTP. */
  readonly oauth_resource_metadata?: IMcpOAuthResourceMetadataConfig;
  /** Which SDK methods the code tool may call (UNCONFIRMED in the reference). */
  readonly code_exec_permissions?: IMcpCodeExecPermissionsConfig;
  /** OAuth for pre-registered apps (UNCONFIRMED in the reference). */
  readonly oauth_authorization_flow?: IMcpOAuthAuthorizationFlowConfig;
  /** Where the server package is published: the shared keys plus Docker. */
  readonly publish?: IMcpServerPublishConfig;
  /** Deprecated and schema-only: Stainless hosting, replaced by a dashboard toggle. */
  readonly host?: IMcpServerHostConfig;
}
