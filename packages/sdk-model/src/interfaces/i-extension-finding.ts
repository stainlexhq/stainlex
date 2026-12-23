import type { DiagnosticSeverity } from '@stainlex/diagnostics';

/**
 * What the extension scan decided about one extension, before it is given a location.
 */
export interface IExtensionFinding {
  /** The diagnostic code. */
  code: string;
  /** The severity. */
  severity: DiagnosticSeverity;
  /** The message. */
  message: string;
  /** The suggested fix, or `null`. */
  fix: string | null;
  /**
   * Maintainer text, the owner and phase behind the finding, which goes in the diagnostic's
   * `detail`, never its message (design v1 §5.3, task 1312); absent for none.
   */
  detail?: string;
}
