import type { DiagnosticSeverity } from '@stainlex/diagnostics';

import type { IImportFindingSite } from './i-import-finding-site.js';

/**
 * One `Import/*` finding an importer or annotation rule reports with no source position.
 */
export interface IImportFindingRequest {
  /** The `Import/*` code, from `importDiagnosticCodes`. */
  code: string;
  /** The severity the catalogue allows for the code. */
  severity: DiagnosticSeverity;
  /** One sentence, in the user's terms. */
  message: string;
  /** What to do next. */
  fix: string;
  /** The vendor doc or open ruling behind the finding, for `detail`. */
  reason: string;
  /** Where in a source file the item is, or absent for a finding with no file position. */
  site?: IImportFindingSite;
}
