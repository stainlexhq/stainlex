import type { IMcpCodePermissionsModel } from './i-mcp-code-permissions-model.js';
import type { IMcpDockerPublishingModel } from './i-mcp-docker-publishing-model.js';
import type { IMcpOAuthAuthorizationFlowModel } from './i-mcp-oauth-authorization-flow-model.js';
import type { IMcpOAuthResourceMetadataModel } from './i-mcp-oauth-resource-metadata-model.js';

/**
 * The MCP server package of the TypeScript SDK, from `targets.typescript.options.mcp_server` with its
 * defaults applied (F31, M8 task 706).
 *
 * @remarks
 * Defaults are cited from `wiki/03-stainless-reference/targets/mcp.md`: `mcp_server: true` is the
 * object form with every key absent. The deprecated `enable_get_agentic_help_tool` and `host` keys
 * are not carried: they change nothing Stainless still generates.
 */
export interface IMcpServerModel {
  /** `package_name`, else the TypeScript package name with `-mcp` appended (mcp.md). */
  packageName: string;
  /** Whether the code-execution tool is generated: `enable_code_tool`, default `true` ([SCH]). */
  isCodeToolEnabled: boolean;
  /** Whether the docs-search tool is generated: `enable_docs_tool`, default `true` ([SCH]). */
  isDocsToolEnabled: boolean;
  /** Whether a Cloudflare Worker is emitted: `generate_cloudflare_worker`, default `false`. */
  isCloudflareWorkerGenerated: boolean;
  /** The text sent to clients at initialisation, or `null` to send none (mcp.md). */
  instructions: string | null;
  /** The OAuth metadata advertised over Streamable HTTP, or `null` when the block is absent. */
  oauthResourceMetadata: IMcpOAuthResourceMetadataModel | null;
  /** The OAuth endpoints of a pre-registered app, or `null` when the block is absent. */
  oauthAuthorizationFlow: IMcpOAuthAuthorizationFlowModel | null;
  /** Which SDK methods the code tool may call; every member unset when the block is absent. */
  codePermissions: IMcpCodePermissionsModel;
  /** The Docker image published for the server, or `null` when `publish.docker` is absent or `false`. */
  docker: IMcpDockerPublishingModel | null;
}
