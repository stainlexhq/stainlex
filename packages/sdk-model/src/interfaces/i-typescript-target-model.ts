import type { IConfiguredTargetModel } from './i-configured-target-model.js';
import type { IMcpServerModel } from './i-mcp-server-model.js';

/**
 * The TypeScript target's options the SDK model carries beyond its package, from
 * `targets.typescript` (or the deprecated `targets.node`) (F21, F31).
 *
 * @remarks
 * Built whenever the target is present and not skipped, beside `pythonTarget` and `goTarget`.
 * `target` is `typescript`, and `packageName` is `targets.typescript.package_name`.
 */
export interface ITypeScriptTargetModel extends IConfiguredTargetModel {
  /**
   * The repository `targets.typescript.production_repo` names, without its `#branch`: `org/repo`, or `null` when it
   * names none, resolved as Python's and Go's are (R44, R56). npm compares it with the repository that publishes (F39).
   */
  repositorySlug?: string | null;
  /**
   * The MCP server package generated under `packages/mcp-server`, from `options.mcp_server`, or
   * `null` when it is absent or `false` (F31).
   */
  mcpServer: IMcpServerModel | null;
}
