import type { DiagnosticSeverity } from '@stainlex/diagnostics';

/**
 * What `stainlex explain <code>` says about one diagnostic code, from the diagnostic catalogue (M11 design v2 §5.2).
 */
export interface IDiagnosticExplanation {
  /** The code, for example `Config/UndocumentedKey`. */
  code: string;
  /** The severities a run may raise the code at. */
  allowedSeverities: readonly DiagnosticSeverity[];
  /** The id of the feature that raises the code, for example `F2`. */
  owner: string;
  /** What the code means, Markdown kept. */
  meaning: string;
}
