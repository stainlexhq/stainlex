import type { McpAccess } from '../enums/mcp-access.enum.js';
import type { ICliCommandDoc } from './i-cli-command-doc.js';
import type { ICliCommandGroup } from './i-cli-command-group.js';
import type { ICliOptionDoc } from './i-cli-option-doc.js';
import type { ICommandRun } from './i-command-run.js';
import type { IMcpToolDefinition } from './i-mcp-tool-definition.js';

/**
 * What stays fixed for one `stainlex mcp` session: the registry, the access the flags give, and the tools they serve.
 */
export interface IMcpToolSession {
  /** Runs each call's command line. */
  readonly commandRun: ICommandRun;
  /** The absolute directory every tool runs in. */
  readonly startDirectory: string;
  /** Every registered command. */
  readonly commands: readonly ICliCommandDoc[];
  /** The program's global flags. */
  readonly globalOptions: readonly ICliOptionDoc[];
  /** The `--allow` level. */
  readonly access: McpAccess;
  /** The enabled toolsets. */
  readonly toolsets: readonly ICliCommandGroup[];
  /** The tools the level and the toolsets serve. */
  readonly tools: readonly IMcpToolDefinition[];
}
