/**
 * One command line run inside the current process, as `stainlex mcp` runs a tool call (M11 design v2 §2.3).
 */
export interface ICommandLine {
  /** The arguments after `stainlex`, exactly as a shell would pass them: no shell parsing happens. */
  readonly arguments: readonly string[];
  /**
   * The absolute directory the command runs in, as a top-level run's `startDirectory`. Relative paths are refused,
   * because resolving one would read the process's working directory, which a nested run must never depend on.
   */
  readonly startDirectory: string;
  /** Aborted to cancel this one run: its own pipeline is stopped, and every other run goes on. */
  readonly cancelSignal: AbortSignal;
}
