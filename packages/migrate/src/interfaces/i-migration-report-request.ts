import type { IDiagnostic } from '@stainlex/diagnostics';

import type { IImportSummary } from './i-import-summary.js';
import type { IMigrationClassification } from './i-migration-classification.js';
import type { IManualExportItem } from './i-manual-export-item.js';
import type { IMigrationInputs } from './i-migration-inputs.js';

/**
 * What one migration report is written from.
 */
export interface IMigrationReportRequest {
  /** What was read, or `null` when the run stopped before discovery returned. */
  inputs: IMigrationInputs | null;
  /** The classification, or `null` when the config or spec did not load. */
  classification: IMigrationClassification | null;
  /**
   * The run's diagnostics after `diagnostics.ignored` was applied, in the collector's order
   * (severity, file, line, column, code) and with paths relative to the workspace root.
   */
  diagnostics: readonly IDiagnostic[];
  /**
   * The export items `--check-export` cannot verify, listed under next steps as manual; absent
   * without `--check-export`.
   */
  manualExportItems?: readonly IManualExportItem[];
  /**
   * Whether the run only previews an import where no config exists yet, so there is no config to
   * classify and its absence does not fail the report.
   */
  isPreviewWithoutConfig: boolean;
  /** The import planned or applied, or `null` when there is no source. */
  importSummary: IImportSummary | null;
}
