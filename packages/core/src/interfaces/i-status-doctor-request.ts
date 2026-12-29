import type { IDiagnostic } from '@stainlex/diagnostics';
import type { IStatusConfig, StatusConfigPart } from '@stainlex/status';

/** What `status doctor` is asked to look at (F50, design part 3 §16.1). */
export interface IStatusDoctorRequest {
  /** The parts of `status.yml` that are on. */
  config: IStatusConfig;
  /** The parts that a fault in `status.yml` switches off. */
  offParts: readonly StatusConfigPart[];
  /** Every fault of `status.yml`. */
  configDiagnostics: readonly IDiagnostic[];
  /** The absolute folder of `status.yml`, which a store such as `./page` is in. */
  configDirectory: string;
  /** The absolute path of the database. */
  databasePath: string;
  /** The port that the server listens on. */
  adminPort: number;
}
