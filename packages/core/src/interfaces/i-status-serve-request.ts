import type { IDiagnostic } from '@stainlex/diagnostics';
import type { LogLine, StatusConfigPart } from '@stainlex/status';

import type { IRunnableStatusConfig } from './i-runnable-status-config.js';

/** What `status serve` is asked to do (F50, design part 1 §1). */
export interface IStatusServeRequest {
  /** The parts of `status.yml` that are on. */
  config: IRunnableStatusConfig;
  /** The parts that a fault in `status.yml` switches off, for the admin to say so. */
  offParts: readonly StatusConfigPart[];
  /** Every fault of `status.yml`, for `GET P/doctor`. */
  configDiagnostics: readonly IDiagnostic[];
  /** The absolute folder of `status.yml`, which a store such as `./page` is in. */
  configDirectory: string;
  /** The absolute path of the database, which is made when it is not there; its folder must exist. */
  databasePath: string;
  /** The port of the admin; `0` picks a free one. */
  adminPort: number;
  /** The port where readers sign up for emails, used only with a `subscriberUrl`; `0` picks a free one. */
  subscriberPort: number;
  /**
   * Told once the server answers.
   *
   * @param adminPort - the port the admin listens on.
   * @param subscriberPort - the port for subscribers; `null` without a sign-up, or when that port cannot be used.
   */
  onListening: (adminPort: number, subscriberPort: number | null) => void;
  /** Told of something about the store that a person should know and that does not stop the server. */
  onDiagnostic: (diagnostic: IDiagnostic) => void;
  /** Told, in one line without a secret, of whatever fails while the server runs. */
  reportFailure: (line: LogLine) => void;
}
