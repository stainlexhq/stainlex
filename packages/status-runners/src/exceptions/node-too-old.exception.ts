import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a command needs the status database and runs on a Node older than its SQLite is fit for (F50, design part
 * 1 §4.1).
 *
 * @remarks
 * Exit `1`. Only what opens the database raises it: the rest of the CLI runs on any Node 24.
 */
export class NodeTooOldException extends DomainException {
  readonly code = 'Status/NodeTooOld';

  readonly exitCode = 1;

  /**
   * @param nodeVersion - the running Node's version.
   * @param minimumVersion - the oldest version that will do.
   */
  constructor(nodeVersion: string, minimumVersion: string) {
    super(
      `The status database needs Node ${minimumVersion} or newer, and this is Node ${nodeVersion}. Install a newer Node, or use the stainlex-status image.`,
    );
  }
}
