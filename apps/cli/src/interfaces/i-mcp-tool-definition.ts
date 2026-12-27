import type { IMcpToolAnnotations } from './i-mcp-tool-annotations.js';
import type { IMcpToolInputSchema } from './i-mcp-tool-input-schema.js';

/**
 * One tool of `stainlex mcp`, derived from a registered command, never hand-written (M11 design v2 §3, D210).
 */
export interface IMcpToolDefinition {
  /** The command path with spaces as underscores, bare: `release_status`. */
  name: string;
  /** `stainlex <path>`. */
  title: string;
  /** The command's description, then `Runs stainlex <path>.` and what the tool can do at this access level. */
  description: string;
  /** The closed schema of the tool's input. */
  inputSchema: IMcpToolInputSchema;
  /** The hints derived from the highest exposed effect. */
  annotations: IMcpToolAnnotations;
  /** The command path the tool runs, for example `release status`. */
  commandPath: string;
  /** The flags appended to every call because leaving them out would reach above the access level (`--offline`). */
  forcedArguments: readonly string[];
}
