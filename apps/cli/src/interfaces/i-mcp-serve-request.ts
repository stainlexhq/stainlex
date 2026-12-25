import type { IMcpCallContext } from './i-mcp-call-context.js';
import type { IMcpToolCallResult } from './i-mcp-tool-call-result.js';
import type { IMcpToolDefinition } from './i-mcp-tool-definition.js';

/**
 * What `McpServerService.serve` needs to serve one connection (M11 design v2 §2.4).
 */
export interface IMcpServeRequest {
  /** The stainlex version the server reports. */
  readonly version: string;
  /** The text the client gives its model at the start of the session. */
  readonly instructions: string;
  /** The tools `tools/list` answers with; the list never changes within a connection. */
  readonly tools: readonly IMcpToolDefinition[];
  /**
   * Answers one `tools/call`.
   *
   * @param name - the tool.
   * @param input - what the client sent, not checked yet.
   * @param context - the cancel signal and the progress channel.
   * @throws McpToolNotServedException when the tool is not one of {@link tools}.
   */
  readonly callTool: (
    name: string,
    input: unknown,
    context: IMcpCallContext,
  ) => Promise<IMcpToolCallResult>;
  /**
   * Called synchronously when the transport closes, which includes the client ending stdin. It must do its work
   * before it returns: Claude Code on Windows ends the process tree 300 ms after closing stdin (D217).
   */
  readonly onClosed: () => void;
  /** Called with what the connection could not read or write; the session goes on. */
  readonly onError: (error: Error) => void;
  /** Aborted to end the session from this side, as Ctrl+C does. */
  readonly interruptSignal: AbortSignal;
}
