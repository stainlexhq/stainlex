import type { DiagnosticSeverity } from '@stainlex/diagnostics';

/**
 * What one finding about a vendor annotation says, before it is placed: an annotation rule sees only
 * its value and the pointer of the object that carries it.
 */
export interface IAnnotationFinding {
  /** The `Import/*` code. */
  code: string;
  /** The severity the catalogue allows for the code. */
  severity: DiagnosticSeverity;
  /** The extension, such as `x-speakeasy-errors`. */
  extensionName: string;
  /** The JSON pointer of the object that carries it. */
  pointer: string;
  /** What happened to the value, ending without a full stop. */
  message: string;
  /** What the user does about it. */
  fix: string;
}
