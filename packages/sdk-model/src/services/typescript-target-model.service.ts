import {
  type ICodeflowConfig,
  type IMcpCodeExecPermissionsConfig,
  type IMcpDockerPublishConfig,
  type IMcpOAuthAuthorizationFlowConfig,
  type IMcpOAuthResourceMetadataConfig,
  type IMcpServerConfig,
  type IMcpServerPublishConfig,
  type IStainlessConfig,
  resolveProductionRepo,
  resolveRepositorySlug,
} from '@stainlex/config';

import { npmRegistry } from '../constants/package-registries.constant.js';
import { mcpServerPackageDirectory } from '../constants/target-package-directory.constant.js';
import type { IMcpCodePermissionsModel } from '../interfaces/i-mcp-code-permissions-model.js';
import type { IMcpDockerPublishingModel } from '../interfaces/i-mcp-docker-publishing-model.js';
import type { IMcpOAuthAuthorizationFlowModel } from '../interfaces/i-mcp-oauth-authorization-flow-model.js';
import type { IMcpOAuthResourceMetadataModel } from '../interfaces/i-mcp-oauth-resource-metadata-model.js';
import type { IMcpServerModel } from '../interfaces/i-mcp-server-model.js';
import type { ITargetPackageModel } from '../interfaces/i-target-package-model.js';
import type { ITypeScriptTargetModel } from '../interfaces/i-typescript-target-model.js';

/** The suffix the MCP package name takes after the TypeScript package's when none is set (mcp.md). */
const mcpPackageNameSuffix = '-mcp';

/** The registry a Docker image is pushed to when `registry` is not set ([SCH], mcp.md). */
const defaultDockerRegistry = 'docker.io';

/** The bundle the MCP server's build leaves in its package (`scripts/pack-bundle`), named after the server. */
const mcpBundlePattern = '*.mcpb';

/**
 * Builds the TypeScript target model, whose MCP server comes from
 * `targets.typescript.options.mcp_server` (F31, M8 tasks 706 and 709), and the MCP server's package
 * entry.
 *
 * @remarks
 * The defaults are the cited ones (`wiki/03-stainless-reference/targets/mcp.md`): both tools on, no
 * Worker, no instructions, every permission unset. `mcp_server: true` is the object form with every
 * key absent. Nothing here reads the spec; the TypeScript writer reads only the result (R56).
 */
export class TypeScriptTargetModelService {
  /**
   * Builds the TypeScript target model.
   *
   * @param config - the validated config, in which validation has already renamed a deprecated
   *   `targets.node` to `targets.typescript` (F21), so `targets.node.options.mcp_server` is read here.
   * @returns the model from `targets.typescript`, or `null` when it is absent or skipped.
   */
  buildTypeScriptTarget(config: IStainlessConfig): ITypeScriptTargetModel | null {
    const typescript = config.targets?.typescript;
    if (typescript === undefined || typescript.skip === true) {
      return null;
    }
    return {
      target: 'typescript',
      packageName: typescript.package_name,
      // The schema requires package_name of an enabled target, so the fallback is never read.
      mcpServer: this.buildMcpServer(
        typescript.options?.mcp_server,
        typescript.package_name ?? '',
        config.codeflow ?? {},
      ),
      repositorySlug: resolveRepositorySlug(
        resolveProductionRepo(typescript.production_repo, config.organization.github_org),
      ),
    };
  }

  /**
   * Builds the MCP server model.
   *
   * @param mcpServer - `options.mcp_server` as written: absent, a flag or the object form.
   * @param typescriptPackageName - the TypeScript package name, which the default MCP package name
   *   extends.
   * @param codeflow - `codeflow`, which can turn publishing off and names the default environment.
   * @returns the model, or `null` when `mcp_server` is absent or `false`.
   */
  private buildMcpServer(
    mcpServer: boolean | IMcpServerConfig | undefined,
    typescriptPackageName: string,
    codeflow: ICodeflowConfig,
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
      docker: this.toDocker(options.publish, codeflow),
    };
  }

  /**
   * Lists the MCP server's package, which ships beside the TypeScript package it wraps: same target,
   * the MCP package name, `packages/mcp-server`, and the TypeScript package's registries (the
   * server is published with the same version as the SDK, mcp.md). Its release asset is the MCPB bundle its
   * build packs (M9 task 757).
   *
   * @param typescriptPackage - the TypeScript target's root package.
   * @param mcpServer - the MCP server model, or `null`.
   * @returns the one entry, or none when there is no MCP server.
   */
  listMcpServerPackages(
    typescriptPackage: ITargetPackageModel,
    mcpServer: IMcpServerModel | null,
  ): ITargetPackageModel[] {
    if (mcpServer === null) {
      return [];
    }
    return [
      {
        target: typescriptPackage.target,
        packageName: mcpServer.packageName,
        directory: mcpServerPackageDirectory,
        registries: typescriptPackage.registries.filter(({ registry }) => registry === npmRegistry),
        releaseAssetPattern: mcpBundlePattern,
      },
    ];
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
   * @returns the image, or `null` when the key is absent or `false`, or under `codeflow.publish_packages: false`.
   * @remarks
   * `true`, which the reference does not document (mcp.md), and an object without `image_name` name no image. No name is
   * made up for them: `imageName` is `null`, which the TypeScript target refuses.
   */
  private toDocker(
    publish: IMcpServerPublishConfig | undefined,
    codeflow: ICodeflowConfig,
  ): IMcpDockerPublishingModel | null {
    const settings =
      codeflow.publish_packages === false ? null : this.toDockerSettings(publish?.docker);
    if (settings === null) {
      return null;
    }
    return {
      imageName: settings.image_name ?? null,
      registry: settings.registry ?? defaultDockerRegistry,
      releaseEnvironment: settings.release_environment ?? codeflow.release_environment ?? null,
    };
  }

  /**
   * Reads the short forms of `publish.docker` as the object form: a string names the image, `true` sets nothing, and
   * `false`, like no key, is `null`.
   */
  private toDockerSettings(
    docker: string | boolean | IMcpDockerPublishConfig | undefined,
  ): IMcpDockerPublishConfig | null {
    if (docker === undefined || docker === false) {
      return null;
    }
    if (typeof docker === 'string') {
      return { image_name: docker };
    }
    return docker === true ? {} : docker;
  }
}
