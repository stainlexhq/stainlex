/**
 * How the driver makes one scenario call and what it reports back (M2a modes, then M2b's
 * `consumeStream`, `downloadToFile` and `webSocketSession`).
 */
export enum CallMode {
  /** Awaits the call and reports the parsed data. */
  await = 'await',
  /** Iterates every item of a paginated list and reports the item array. */
  iterateAll = 'iterateAll',
  /** Walks the pages with `hasNextPage()` and `getNextPage()` and reports one item array per page. */
  pages = 'pages',
  /** Aborts the call after `abortAfterMs` milliseconds. */
  abortAfterMs = 'abortAfterMs',
  /** Starts `concurrency` copies of the call at once and reports each run. */
  concurrent = 'concurrent',
  /** Awaits `withResponse()` and reports `data` and the response. */
  withResponse = 'withResponse',
  /**
   * Awaits the call, then reads it with `for await` and reports the item array; with `breakAfter`, leaves
   * the loop after that many items (M2b task 63).
   */
  consumeStream = 'consumeStream',
  /**
   * Awaits the call, a `Response`, pipes its body to `runs/<key>/download.bin`, stopping after
   * `readBytes` when set, and reports `{ bytesWritten, sha256 }` of the file (M2b task 64).
   */
  downloadToFile = 'downloadToFile',
  /**
   * Opens the target's WebSocket class with the client and the request options, runs the `session`
   * steps in order, and reports `{ received, closeCode, reconnects }` (M2b task 65).
   */
  webSocketSession = 'webSocketSession',
  /**
   * Lists the generated MCP server's tools and reports each one's `name` and `inputSchema`, in the server's
   * order (F31, M9 task 762). The call's `target` is `tools/list`.
   */
  mcpListTools = 'mcpListTools',
  /**
   * Calls the MCP tool the call's `target` names with its `args`, and reports what the tool answered: the JSON
   * of its one text, else its texts joined by a blank line. A result marked as an error is a `client` error with
   * that text.
   */
  mcpCallTool = 'mcpCallTool',
  /**
   * Sends one plain HTTP request to the MCP server and reports its answer, for what a client of the protocol does
   * not see. The call's `target` is the method and the path, `GET /health`; its `args` are `headers` and `body`.
   */
  mcpHttpRequest = 'mcpHttpRequest',
}
