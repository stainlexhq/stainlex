/**
 * What `McpServerService.serve` needs to serve one connection (M11 design v2 §2.4).
 */
export interface IMcpServeRequest {
  /** The stainlex version the server reports. */
  readonly version: string;
  /** The text the client gives its model at the start of the session. */
  readonly instructions: string;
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
