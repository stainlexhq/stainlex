import type { CallToolResult, JSONObject, LoggingLevel, Tool } from '@modelcontextprotocol/client';

/**
 * The shapes of the shared MCP stdio session (M8 task 727, design appendix 1 §E): what an end-to-end suite
 * needs to start any stdio MCP server, generated (M9) or stainlex's own (M11), and talk to it.
 */

/** How to start one stdio MCP server. */
export interface IMcpStdioSessionRequest {
  /** The executable, started without a shell. */
  readonly command: string;
  /** Its arguments. */
  readonly args: readonly string[];
  /** The directory it runs in. */
  readonly cwd: string;
  /**
   * The variables set on top of the few the MCP SDK passes to every server (`PATH`, the home and system
   * directories); nothing else of the test process's environment reaches the server.
   */
  readonly env: Readonly<Record<string, string>>;
  /** How long the connection and each request may take before it fails. */
  readonly requestTimeoutMs: number;
  /**
   * The one protocol version the client accepts, such as `2026-07-28`; left out, it opens with the `initialize`
   * handshake today's clients send, which offers `2025-11-25`.
   */
  readonly pinnedProtocolVersion?: string;
}

/** A connected session with one server process. */
export interface IMcpStdioSession {
  /** The protocol version the client and the server agreed on, such as `2025-11-25`. */
  readonly protocolVersion: string | undefined;
  /** The text the server gave for the model, or `undefined` when it gave none. */
  readonly instructions: string | undefined;
  /**
   * Lists the server's tools.
   *
   * @returns every tool, all pages of them, in the server's order.
   */
  listTools(): Promise<readonly Tool[]>;
  /**
   * Calls one tool.
   *
   * @param name - the tool's name.
   * @param input - its arguments.
   * @returns the result, `isError` ones included: only a protocol error rejects.
   */
  callTool(name: string, input: JSONObject): Promise<CallToolResult>;
  /**
   * Asks the server to log from a level on (`logging/setLevel`).
   *
   * @param level - the MCP log level.
   */
  setLogLevel(level: LoggingLevel): Promise<void>;
  /**
   * Reads what the server has written to stdout.
   *
   * @returns every complete line so far, as written, whether or not it is JSON-RPC, so a suite can prove a
   *   server writes nothing else there.
   */
  stdoutLines(): readonly string[];
  /**
   * Reads what the server has written to stderr.
   *
   * @returns the text so far.
   */
  stderrText(): string;
  /**
   * Closes the server's stdin, as a client that leaves does, and waits for the server to exit; a server
   * still running after the grace is killed, with every process it started. The wait is bounded: a process the
   * server leaves behind may keep the pipes open, and is not waited for.
   *
   * @returns its exit code, or `null` when it had to be killed.
   */
  close(): Promise<number | null>;
}
