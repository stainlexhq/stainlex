import type {
  IMcpCodeExecPermissionsConfig,
  IMcpOAuthAuthorizationFlowConfig,
  IMcpOAuthResourceMetadataConfig,
  IMcpServerConfig,
  IMcpServerPublishConfig,
} from '@stainlex/config';

import type { IMcpCodePermissionsModel } from '../interfaces/i-mcp-code-permissions-model.js';
import type { IMcpDockerPublishingModel } from '../interfaces/i-mcp-docker-publishing-model.js';
import type { IMcpOAuthAuthorizationFlowModel } from '../interfaces/i-mcp-oauth-authorization-flow-model.js';
import type { IMcpOAuthResourceMetadataModel } from '../interfaces/i-mcp-oauth-resource-metadata-model.js';
import type { IMcpServerModel } from '../interfaces/i-mcp-server-model.js';

/** The suffix the MCP package name takes after the TypeScript package's when none is set (mcp.md). */
const mcpPackageNameSuffix = '-mcp';

/** The registry a Docker image is pushed to when `registry` is not set ([SCH], mcp.md). */
const defaultDockerRegistry = 'docker.io';

/**
 * Builds the MCP server model from `targets.typescript.options.mcp_server` (F31, M8 task 706).
 *
 * @remarks
 * The defaults are the cited ones (`wiki/03-stainless-reference/targets/mcp.md`): both tools on, no
 * Worker, no instructions, every permission unset. `mcp_server: true` is the object form with every
 * key absent. Nothing here reads the spec; the TypeScript writer reads only the result (R56).
 */
export class McpServerModelService {
  /**
   * Builds the MCP server model.
   *
   * @param mcpServer - `options.mcp_server` as written: absent, a flag or the object form.
   * @param typescriptPackageName - the TypeScript package name, which the default MCP package name
   *   extends.
   * @returns the model, or `null` when `mcp_server` is absent or `false`.
   */
  buildMcpServer(
    mcpServer: boolean | IMcpServerConfig | undefined,
    typescriptPackageName: string,
  ): IMcpServerModel | null {
    if (mcpServer === undefined || mcpServer === false) {
      return null;
    }
    const options = mcpServer === true ? {} : mcpServer;
    return {
      packageName: options.package_name ?? `${typescriptPackageName}${mcpPackageNameSuffix}`,
      ...this.toOutputSwitches(options),
      instructions: options.instructions ?? null,
      oauthResourceMetadata: this.toResourceMetadata(options.oauth_resource_metadata),
      oauthAuthorizationFlow: this.toAuthorizationFlow(options.oauth_authorization_flow),
      codePermissions: this.toCodePermissions(options.code_exec_permissions ?? {}),
      docker: this.toDocker(options.publish),
    };
  }

  /**
   * Maps the switches that pick what is generated: both tools on and no Worker unless set ([SCH]).
   *
   * @returns the tool and Worker switches.
   */
  private toOutputSwitches(
    options: IMcpServerConfig,
  ): Pick<
    IMcpServerModel,
    'isCodeToolEnabled' | 'isDocsToolEnabled' | 'isCloudflareWorkerGenerated'
  > {
    return {
      isCodeToolEnabled: options.enable_code_tool ?? true,
      isDocsToolEnabled: options.enable_docs_tool ?? true,
      isCloudflareWorkerGenerated: options.generate_cloudflare_worker ?? false,
    };
  }

  /**
   * Maps `oauth_resource_metadata`.
   *
   * @returns the metadata, or `null` when the block is absent.
   */
  private toResourceMetadata(
    metadata: IMcpOAuthResourceMetadataConfig | undefined,
  ): IMcpOAuthResourceMetadataModel | null {
    if (metadata === undefined) {
      return null;
    }
    return {
      authorizationServers: metadata.authorization_servers ?? [],
      scopesSupported: metadata.scopes_supported ?? null,
    };
  }

  /**
   * Maps `oauth_authorization_flow`.
   *
   * @returns the flow, or `null` when the block is absent.
   */
  private toAuthorizationFlow(
    flow: IMcpOAuthAuthorizationFlowConfig | undefined,
  ): IMcpOAuthAuthorizationFlowModel | null {
    if (flow === undefined) {
      return null;
    }
    return {
      tokenUrl: flow.token_url ?? null,
      authorizationUrl: flow.authorization_url ?? null,
      scopes: flow.scopes ?? [],
    };
  }

  /** Maps `code_exec_permissions` (`{}` when absent): an unset key stays `null`, blocks stay empty. */
  private toCodePermissions(permissions: IMcpCodeExecPermissionsConfig): IMcpCodePermissionsModel {
    return {
      isHttpGetAllowed: permissions.allow_http_gets ?? null,
      allowedMethodPatterns: permissions.allowed_methods ?? null,
      blockedMethodPatterns: permissions.blocked_methods ?? [],
    };
  }

  /**
   * Maps `publish.docker`: a string is the image name, the object form names it in `image_name`.
   *
   * @returns the image, or `null` when the key is absent, a flag, or an object with no `image_name`.
   * @remarks
   * `true` names no image and the reference documents only `false`, a string and the object (mcp.md),
   * so it publishes nothing here; M9, which honours the key, decides whether it raises a finding.
   */
  private toDocker(publish: IMcpServerPublishConfig | undefined): IMcpDockerPublishingModel | null {
    const docker = publish?.docker;
    if (typeof docker === 'string') {
      return { imageName: docker, registry: defaultDockerRegistry, releaseEnvironment: null };
    }
    if (typeof docker !== 'object' || docker.image_name === undefined) {
      return null;
    }
    return {
      imageName: docker.image_name,
      registry: docker.registry ?? defaultDockerRegistry,
      releaseEnvironment: docker.release_environment ?? null,
    };
  }
}
