import type { ITargetSkipOutcome } from './i-target-skip-outcome.js';

/** What a target writes once what its MCP server cannot have is left out (`McpRefusalService`, R93). */
export type IMcpRefusalOutcome = Pick<
  ITargetSkipOutcome,
  'inspection' | 'mcpHiddenMembers' | 'mcpOmissions' | 'writtenModel'
>;
