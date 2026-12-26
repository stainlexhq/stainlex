import { DiagnosticSeverity } from '@stainlex/diagnostics';

import { targetsSection } from '../constants/config-sections.constant.js';
import { resolveReleaseBranch } from '../constants/release-branch.constant.js';
import type { IConfigDocument } from '../interfaces/i-config-document.js';
import type { IMcpServerConfig } from '../interfaces/i-mcp-server-config.js';
import type { IMcpServerKeyReportRequest } from '../interfaces/i-mcp-server-key-report-request.js';
import type { IMcpServerKeyFinding } from '../interfaces/i-mcp-server-key-finding.js';
import type { IReleasePublishConfig } from '../interfaces/i-release-publish-config.js';
import type { IStainlessConfig } from '../interfaces/i-stainless-config.js';

/** The target whose option the MCP server is. */
const typescriptTarget = 'typescript';

/** The two spellings of that target, the current one first. */
const targetSpellings = [typescriptTarget, 'node'] as const;

/** The release settings the server shares with the SDK. */
const releaseKeys = ['branch', 'prerelease'] as const;

/** The owner line every finding here carries as its detail. */
const ownerDetail = 'Owner: F31, phase 3 (D198).';

/**
 * The `mcp_server` keys that no longer do anything, with the reason each note gives (D198): the tool the first
 * names was removed, and the second is what stainlex's endpoint tools do anyway.
 */
const deprecatedMcpKeys = [
  { name: 'enable_get_agentic_help_tool', reason: 'the tool was removed' },
  {
    name: 'enable_all_resources',
    reason: 'endpoint tools expose every method unless `mcp: false`',
  },
] as const;

/**
 * Says what the `mcp_server` keys that cannot be followed as written do instead (F31, D198, P1).
 *
 * @remarks
 * - `enable_get_agentic_help_tool` and `enable_all_resources` are `Config/Deprecated` Notes.
 * - `host.stainless` is a `Migration/HostedServiceKey` Note: stainlex hosts nothing (P8).
 * - `publish.release.{branch, prerelease}` can only repeat the SDK's own values, because one release ships both
 *   packages; a different value is a `Config/KeyNotApplicable` Warning naming the SDK's.
 *
 * Both tools off is not here: the TypeScript target raises it (`MCP/NoToolsEnabled`).
 *
 * Reports only in a run that generates the TypeScript target, as the unhonoured-key report does (R41).
 */
export class McpServerKeyReportService {
  /**
   * Reports the MCP server's keys.
   *
   * @param request - the config, loaded and validated, the generated targets and the collector.
   */
  report({
    configDocument,
    config,
    generatedTargets,
    collector,
  }: IMcpServerKeyReportRequest): void {
    const mcpServer = config.targets?.typescript?.options?.mcp_server;
    if (typeof mcpServer !== 'object' || !generatedTargets.includes(typescriptTarget)) {
      return;
    }
    const spelling = this.resolveSpelling(configDocument);
    const rootPath = `${targetsSection}.${spelling}.options.mcp_server`;
    const findings = [
      ...this.findDeprecatedKeys(rootPath, mcpServer),
      ...this.findHostedKey(rootPath, mcpServer),
      ...this.findReleaseDifferences(rootPath, mcpServer, this.resolveSdkRelease(config)),
    ];
    for (const { keyPath, ...finding } of findings) {
      collector.add({
        ...finding,
        detail: ownerDetail,
        location: {
          spec: null,
          config: configDocument.positions.positionOf(keyPath),
          surface: null,
        },
        target: spelling,
      });
    }
  }

  /** Finds which of the target's two names the config uses, for the key paths of the findings. */
  private resolveSpelling(document: IConfigDocument): string {
    return (
      targetSpellings.find(
        (name) => document.positions.positionOf(`${targetsSection}.${name}`) !== null,
      ) ?? typescriptTarget
    );
  }

  /** Resolves the release settings that apply to both packages: the SDK's own. */
  private resolveSdkRelease({
    targets,
    organization,
  }: IStainlessConfig): Required<IReleasePublishConfig> {
    return {
      branch: resolveReleaseBranch(targets, typescriptTarget, organization.github_org),
      // `false` is the key's documented reading when it is absent (`IReleasePublishConfig`).
      prerelease: targets?.typescript?.publish?.release?.prerelease ?? false,
    };
  }

  /** Notes each set key that no longer has an effect. */
  private findDeprecatedKeys(
    rootPath: string,
    mcpServer: IMcpServerConfig,
  ): IMcpServerKeyFinding[] {
    return deprecatedMcpKeys
      .filter(({ name }) => mcpServer[name] !== undefined)
      .map(({ name, reason }) => ({
        keyPath: `${rootPath}.${name}`,
        code: 'Config/Deprecated',
        severity: DiagnosticSeverity.note,
        message: `${rootPath}.${name} is deprecated and has no effect: ${reason}.`,
        fix: `Delete ${rootPath}.${name}.`,
      }));
  }

  /** Notes `host.stainless`, which published the server to Stainless's own hosting. */
  private findHostedKey(rootPath: string, mcpServer: IMcpServerConfig): IMcpServerKeyFinding[] {
    if (mcpServer.host?.stainless === undefined) {
      return [];
    }
    const keyPath = `${rootPath}.host.stainless`;
    return [
      {
        keyPath,
        code: 'Migration/HostedServiceKey',
        severity: DiagnosticSeverity.note,
        message: `${keyPath} published the server to Stainless hosting; stainlex hosts nothing, so it is not used.`,
        fix: 'Run the server yourself: its HTTP transport, Docker image or Cloudflare Worker.',
      },
    ];
  }

  /** Warns of each release setting that differs from the SDK's, which is the one that applies. */
  private findReleaseDifferences(
    rootPath: string,
    mcpServer: IMcpServerConfig,
    sdkRelease: Required<IReleasePublishConfig>,
  ): IMcpServerKeyFinding[] {
    const mcpRelease = mcpServer.publish?.release ?? {};
    return releaseKeys
      .filter((name) => (mcpRelease[name] ?? sdkRelease[name]) !== sdkRelease[name])
      .map((name) => {
        const keyPath = `${rootPath}.publish.release.${name}`;
        return {
          keyPath,
          code: 'Config/KeyNotApplicable',
          severity: DiagnosticSeverity.warning,
          message: `${keyPath} is ignored: the server is released with the SDK, whose ${name} is \`${String(sdkRelease[name])}\`.`,
          fix: `Delete ${keyPath}, or change the SDK's own publish.release.${name}.`,
        };
      });
  }
}
