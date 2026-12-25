import { stripUrlCredentials } from '../services/strip-url-credentials.function.js';

/**
 * The base class for every failure stainlex raises deliberately.
 *
 * Subclasses supply a stable `code` and a process exit code; nothing throws a bare `Error`, so
 * there is exactly one place that decides what a failure looks like to the CLI.
 *
 * @remarks
 * **Anything that is not a `DomainException` is an internal fault and exits `3`.** That is the
 * CLI's equivalent of "internal errors are 500, never 502/503": a bug in stainlex must never be
 * reported as a problem with the user's input. Only `1` (a diagnostic or a failed step) and `2`
 * (invalid usage) are expressible here, so a subclass cannot claim the internal-fault code.
 */
export abstract class DomainException extends Error {
  /** Stable, machine-readable code. Part of the public contract once shipped. */
  abstract readonly code: string;

  /** The process exit code this failure maps to: `1` diagnostic or failed step, `2` invalid usage. */
  abstract readonly exitCode: 1 | 2;

  /**
   * The absolute paths the message names, as data, so the pipeline can rewrite them relative to
   * the workspace root before a front end prints the message (ruling T2a). Empty when it names none.
   */
  readonly reportedPaths: readonly string[];

  /**
   * @param message - the user-facing message. Already resolved by the thrower. The credentials of any URL in it are
   *   removed here, so a thrower may quote a git remote or a command's output as it is.
   * @param reportedPaths - every absolute path the message names, exactly as written in it (POSIX or
   *   native).
   */
  protected constructor(message: string, reportedPaths: readonly string[] = []) {
    super(stripUrlCredentials(message));
    this.name = new.target.name;
    this.reportedPaths = reportedPaths;
  }
}
