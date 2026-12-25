import type { McpAccess } from '../enums/mcp-access.enum.js';

/**
 * The flags of `stainlex mcp`, as commander parses them (M11 design v2 §2.4).
 */
export interface IMcpCommandOptions {
  /** `--cwd`: the directory every tool runs in, relative to the launch directory; absent, the launch directory. */
  cwd?: string;
  /** `--allow`; commander has already checked it is one of the choices. */
  allow: McpAccess;
  /** `--toolsets`: comma-separated slugs, or `all`; not checked yet. */
  toolsets: string;
}
