import type { IMethodMcpConfig, IResourceMcpConfig, IStainlessConfig } from '@stainlex/config';

import type { IMcpExposureModel } from '../interfaces/i-mcp-exposure-model.js';
import type { IMcpResourceExposureModel } from '../interfaces/i-mcp-resource-exposure-model.js';

/** What a resource with no `mcp` key on its path exposes: every tool, with no tags. */
const unconfiguredExposure: IMcpResourceExposureModel = { isExposed: true, tags: [] };

/**
 * Resolves MCP exposure down the resource tree (F31, D171, M8 task 708): whether each resource's and
 * method's tools are generated, the tags they carry, and a method's tool name and description.
 *
 * @remarks
 * `mcp: false` anywhere on the path turns the tools off below it; whether a nested `mcp: true`
 * turns them back on is UNCONFIRMED, so it does not. Tags accumulate outermost first. The keys stay
 * `Config/NotYetHonoured` until M9 lands its reader (key ownership F31); the model only carries
 * them, so a writer never walks up the tree.
 */
export class McpExposureService {
  /**
   * Resolves a resource's exposure from its own `mcp` and every ancestor's.
   *
   * @param keyTokens - the resource's config key tokens, such as
   *   `['resources', 'accounts', 'subresources', 'cards']`.
   * @param resources - the config's `resources`.
   * @returns the exposure.
   */
  resolveResourceExposure(
    keyTokens: readonly string[],
    resources: IStainlessConfig['resources'],
  ): IMcpResourceExposureModel {
    const resourceNames = keyTokens.filter((_token, index) => index % 2 === 1);
    let exposure = unconfiguredExposure;
    let siblings = resources;
    for (const name of resourceNames) {
      const resource =
        siblings !== undefined && Object.hasOwn(siblings, name) ? siblings[name] : undefined;
      exposure = this.applyExposure(resource?.mcp, exposure);
      siblings = resource?.subresources;
    }
    return exposure;
  }

  /**
   * Resolves a method's exposure from its own `mcp` over its resource's.
   *
   * @param mcp - the method's `mcp` as written: absent, a flag or the object form.
   * @param resourceExposure - its resource's resolved exposure.
   * @returns the exposure, with `tool_name` and `description` or `null` for each.
   */
  resolveMethodExposure(
    mcp: boolean | IMethodMcpConfig | undefined,
    resourceExposure: IMcpResourceExposureModel,
  ): IMcpExposureModel {
    const options = typeof mcp === 'object' ? mcp : {};
    return {
      ...this.applyExposure(mcp, resourceExposure),
      toolName: options.tool_name ?? null,
      description: options.description ?? null,
    };
  }

  /**
   * Applies one `mcp` key over what its ancestors resolved: `false` turns the tools off, and the
   * object form's tags follow the inherited ones.
   */
  private applyExposure(
    mcp: boolean | IResourceMcpConfig | undefined,
    inherited: IMcpResourceExposureModel,
  ): IMcpResourceExposureModel {
    const ownTags = typeof mcp === 'object' ? (mcp.tags ?? []) : [];
    return {
      isExposed: inherited.isExposed && mcp !== false,
      tags: [...inherited.tags, ...ownTags],
    };
  }
}
