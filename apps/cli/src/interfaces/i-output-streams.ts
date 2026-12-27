/**
 * Where the CLI's reporter writes: the process's stdout and stderr for a command line typed at a shell, two buffers
 * for a nested run (M11 design v2 §2.2).
 *
 * @remarks
 * The reporter is the only writer to either stream (conventions §3, P6), so swapping this port is enough to keep a
 * nested run's output off the process streams. That matters once `stainlex mcp` serves: there the SDK's stdio
 * transport owns stdout, and one stray byte breaks the client's JSON-RPC framing.
 */
export interface IOutputStreams {
  /**
   * Writes text to standard output.
   *
   * @param text - the text, already ending in a newline.
   */
  writeOut(text: string): void;
  /**
   * Writes text to standard error.
   *
   * @param text - the text, already ending in a newline.
   */
  writeErr(text: string): void;
}
