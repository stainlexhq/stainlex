import type { McpAccess } from '../enums/mcp-access.enum.js';

/**
 * How `stainlex mcp` serves one registered command, for the generated docs (M11 task 850).
 */
export interface IMcpCommandAccess {
  /** The command path, for example `release status`. */
  readonly path: string;
  /** The slug of the toolset the command is in. */
  readonly toolset: string;
  /** Whether the toolset is served when `--toolsets` is left out. */
  readonly isDefaultToolset: boolean;
  /** Whether the command only groups subcommands, so it can never be a tool. */
  readonly isGroup: boolean;
  /** The tool's name, or `null` when no flags serve the command. */
  readonly toolName: string | null;
  /** The lowest `--allow` level that serves the tool, or `null` when none does. */
  readonly access: McpAccess | null;
  /** The flags forced on every call at that level (`--offline`). */
  readonly forcedArguments: readonly string[];
}
