import type { IBrowserConfig } from './i-browser-config.js';
import type { IMcpServerConfig } from './i-mcp-server-config.js';
import type { INodeMigrationConfig } from './i-node-migration-config.js';

/**
 * The `targets.typescript.options` section of `stainless.yml`, as far as the edition opt-outs and
 * the browser guard and the MCP server read it.
 */
export interface ITypeScriptOptions {
  /** The package manager the generated SDK uses. `typescript.2025-10-10` makes `pnpm` the default. */
  readonly package_manager?: 'pnpm' | 'yarn' | 'npm';
  /** The browser guard and the headers sent from a browser (F21, M2c task 117). */
  readonly browser?: IBrowserConfig;
  /** The versions the `node` to `typescript` migration guide names (F21, M2c task 106). */
  readonly node_migration?: INodeMigrationConfig;
  /** Whether the SDK lets users import a subset of its resources, `createClient` (F21, M5c task 507). */
  readonly enable_treeshaking?: boolean;
  /**
   * The MCP server package (F31): `true` generates it with every default, the object form sets its
   * options. Absent or `false` generates none.
   */
  readonly mcp_server?: boolean | IMcpServerConfig;
}
