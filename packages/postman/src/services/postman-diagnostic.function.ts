import type { DiagnosticSeverity, IDiagnostic } from '@stainlex/diagnostics';

/**
 * Builds a diagnostic that points at no file position: the Postman findings concern the generated collection, not the
 * spec or config.
 *
 * @param code - the `Postman/...` diagnostic code.
 * @param severity - the severity.
 * @param message - the message.
 * @param fix - the suggested fix, or `null` when there is none.
 * @returns the diagnostic, with no location, target or (unless given) fix.
 */
export function buildPostmanDiagnostic(
  code: string,
  severity: DiagnosticSeverity,
  message: string,
  fix: string | null = null,
): IDiagnostic {
  return {
    code,
    severity,
    message,
    location: { spec: null, config: null, surface: null },
    target: null,
    fix,
  };
}
