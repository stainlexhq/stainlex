import type { IDiagnostic } from '@stainlex/diagnostics';

import type { StatusConfigPart } from '../enums/status-config-part.enum.js';
import type { IStatusConfig } from './i-status-config.js';

/** What loading `status.yml` gives (F50, design appendix §B). */
export interface IStatusConfigLoad {
  /** The parts that are right, with their secrets. */
  config: IStatusConfig;
  /** The parts that a fault switches off. A part that is not in the file is not among them. */
  offParts: readonly StatusConfigPart[];
  /** Every fault of the file; none of them stops another part. */
  diagnostics: readonly IDiagnostic[];
}
