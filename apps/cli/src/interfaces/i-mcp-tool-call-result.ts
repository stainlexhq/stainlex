import type { IJsonObject } from '@stainlex/config';

import type { IMcpTextContent } from './i-mcp-text-content.js';

/**
 * What a tool call answers, in the MCP `CallToolResult` shape (M11 design v2 §5.1, D215).
 */
export interface IMcpToolCallResult {
  /** The command's own document first, or the file that holds it; then its stderr, then a hint. */
  content: IMcpTextContent[];
  /** The document, parsed, when the command printed one JSON object within the size limit. */
  structuredContent?: IJsonObject;
  /** Whether the command exited with anything but `0`. */
  isError: boolean;
  /** The command's exit code, under `stainlex/exitCode`. */
  _meta: Record<string, number>;
}
