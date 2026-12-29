import type { IDiagnostic } from '@stainlex/diagnostics';
import type { LogLine } from '@stainlex/status';

import type { IRunnableStatusConfig } from './i-runnable-status-config.js';

/** What `status serve` is asked to do (F50, design part 1 §1). */
export interface IStatusServeRequest {
  /** The parts of `status.yml` that are on. */
  config: IRunnableStatusConfig;
  /** The absolute folder of `status.yml`, which a store such as `./page` is in. */
  configDirectory: string;
  /** The absolute path of the database, which is made when it is not there; its folder must exist. */
  databasePath: string;
  /** The port of the admin; `0` picks a free one. */
  adminPort: number;
  /**
   * Told once the admin answers.
   *
   * @param adminPort - the port it listens on.
   */
  onListening: (adminPort: number) => void;
  /** Told of something about the store that a person should know and that does not stop the server. */
  onDiagnostic: (diagnostic: IDiagnostic) => void;
  /** Told, in one line without a secret, of whatever fails while the server runs. */
  reportFailure: (line: LogLine) => void;
}
