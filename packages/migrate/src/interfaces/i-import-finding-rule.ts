import type { DiagnosticSeverity } from '@stainlex/diagnostics';

/**
 * What a kind of `Import/*` finding is: its code, its severity and the sentence it ends with when
 * the caller names none.
 */
export interface IImportFindingRule {
  /** The catalogue code. */
  code: string;
  /** The severity the code allows. */
  severity: DiagnosticSeverity;
  /** The fix sentence the finding takes when its request names none. */
  standardFix: string;
}
