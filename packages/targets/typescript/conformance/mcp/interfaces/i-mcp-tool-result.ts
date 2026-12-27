import type { IMcpContent } from './i-mcp-content';

/** The answer to `tools/call`. */
export interface IMcpToolResult {
  /** Whether the tool could not do its work. */
  isError?: boolean;
  /** The parts of the answer. */
  content: IMcpContent[];
}
