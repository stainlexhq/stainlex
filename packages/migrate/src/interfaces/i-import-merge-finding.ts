import type { DiagnosticSeverity } from '@stainlex/diagnostics';

/**
 * One finding `ImportedConfigMergeService` raises at the spec the guess was made from.
 */
export interface IImportMergeFinding {
  /** The `Import/*` code. */
  code: string;
  /** Its severity, one the catalogue allows for the code. */
  severity: DiagnosticSeverity;
  /** The sentence. */
  message: string;
  /** What the user does about it. */
  fix: string;
}
