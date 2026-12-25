import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

/**
 * Describes a kept scaffold file that an interrupted first build may have left half written (M20 task
 * 1542). It is never repaired: it may be the user's own shorter file.
 *
 * @param target - the target whose scaffold file it is.
 * @param path - the file's POSIX path, relative to the output path.
 * @returns the `Docs/ScaffoldKept` Warning.
 */
export function toHalfWrittenScaffoldDiagnostic(target: string, path: string): IDiagnostic {
  return {
    code: 'Docs/ScaffoldKept',
    severity: DiagnosticSeverity.warning,
    message: `The ${target} target kept '${path}', which holds only the start of what stainlex writes there: an interrupted build may have left it half written.`,
    location: { spec: null, config: null, surface: null },
    target,
    fix: 'If you did not write it, delete it and build again.',
  };
}
