import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js';

/** A tool the server offers to an AI model. */
export interface McpTool {
  definition: Tool;
  /**
   * Runs the tool.
   *
   * @param input what the model sent, not checked yet.
   * @param signal aborted when the client cancels the call or leaves. Stop whatever the call started then: the
   *   server's process ends only once nothing in it is running.
   */
  call: (input: Record<string, unknown>, signal: AbortSignal) => CallToolResult | Promise<CallToolResult>;
}

/** Says why a tool could not do its work, in a result the model can read and react to. */
export function toErrorResult(text: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text }] };
}
