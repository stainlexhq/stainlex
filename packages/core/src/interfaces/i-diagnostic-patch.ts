import type { IFixPatch } from '@stainlex/diagnostics';

/**
 * A diagnostic's patch with the code of the diagnostic it was raised on.
 */
export interface IDiagnosticPatch {
  /** The diagnostic's code. */
  code: string;
  /** The diagnostic's patch. */
  patch: IFixPatch;
}
