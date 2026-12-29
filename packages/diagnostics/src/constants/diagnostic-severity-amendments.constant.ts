import { DiagnosticSeverity } from '../enums/diagnostic-severity.enum.js';
import type { IDiagnosticSeverityAmendment } from '../interfaces/i-diagnostic-severity-amendment.js';

/**
 * Decided deviations from the severities the Stainless catalogue documents.
 *
 * @remarks
 * `tools/generate-diagnostic-catalogue.mjs` reads this file and adds each `addedSeverity` to its
 * code's row in `stainless-diagnostics.constant.ts`, so the generated rows say what stainlex
 * allows rather than what Stainless documents. A deviation is added here only with a decision to
 * cite. Keep each row on one line: the generator reads them line by line.
 */
export const diagnosticSeverityAmendments: readonly IDiagnosticSeverityAmendment[] = [
  // A missing `info.version` alone is a Warning; every other shape problem stays an Error.
  { code: 'OAS/NotValid', addedSeverity: DiagnosticSeverity.warning, source: 'D28' },
  // A broken `$ref` that nothing generated reads is a Warning; one a method uses stays an Error.
  { code: 'OAS/ReferenceNotFound', addedSeverity: DiagnosticSeverity.warning, source: 'D240' },
];
