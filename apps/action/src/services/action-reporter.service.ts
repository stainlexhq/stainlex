import {
  DomainException,
  type DiagnosticJsonService,
  type IDiagnostic,
  stripUrlCredentials,
} from '@stainlex/diagnostics';

/**
 * The action's only writer to stdout and stderr (conventions §3, P6).
 *
 * @remarks
 * - A finished run prints its diagnostics on stdout in F4's JSON shape, so a later step can parse
 *   them.
 * - A run that ended on a deliberate failure prints `error: <message>` on stderr; anything else is
 *   an internal fault and prints `internal error: <message>` with its stack.
 * - Every write is one string with LF line endings (P3).
 */
export class ActionReporterService {
  /**
   * @param diagnosticJsonService - renders diagnostics in F4's JSON shape.
   */
  constructor(private readonly diagnosticJsonService: DiagnosticJsonService) {}

  /**
   * Prints a finished run's diagnostics.
   *
   * @param diagnostics - every diagnostic of the run, in output order.
   */
  reportDiagnostics(diagnostics: readonly IDiagnostic[]): void {
    this.writeOut(this.diagnosticJsonService.toJson(diagnostics));
  }

  /**
   * Prints the failure that ended a run.
   *
   * @param error - what was thrown.
   */
  reportError(error: unknown): void {
    if (error instanceof DomainException) {
      this.writeErr(`error: ${error.message}\n`);
      return;
    }
    const message = error instanceof Error ? error.message : String(error);
    const detail = error instanceof Error ? (error.stack ?? message) : message;
    this.writeErr(stripUrlCredentials(`internal error: ${message}\n${detail}\n`));
  }

  /**
   * Writes text to stdout.
   *
   * @param text - the text, already ending in a newline.
   */
  writeOut(text: string): void {
    process.stdout.write(text);
  }

  /**
   * Writes text to stderr.
   *
   * @param text - the text, already ending in a newline.
   */
  writeErr(text: string): void {
    process.stderr.write(text);
  }
}
