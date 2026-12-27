import type { ISkippedMember } from './i-skipped-member.js';

/**
 * What `--skip-unsupported` has left out of one target so far (`UnsupportedSkipService`, task 1313).
 */
export interface IMemberSkips {
  /** The target whose SDK leaves them out. */
  target: string;
  /** The methods and models left out, in the order they were found. */
  skippedMembers: ISkippedMember[];
  /** The methods left out of the generated MCP server alone, in the order they were found (F31, M9 task 760). */
  mcpHiddenMembers: ISkippedMember[];
  /** The config `name` of each pagination scheme dropped from the target. */
  droppedSchemes: string[];
}
