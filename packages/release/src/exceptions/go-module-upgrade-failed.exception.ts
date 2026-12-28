import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a generated CLI does not work with a released version of its Go SDK (F38, M10 release review I1): Go could
 * not resolve its modules, or the CLI does not build with them as a release builds it.
 *
 * @remarks
 * Exit `1`, a failed step. Nothing was committed, so the CLI's repository is as it was.
 */
export class GoModuleUpgradeFailedException extends DomainException {
  readonly code = 'goModuleUpgradeFailed';

  readonly exitCode = 1;

  /**
   * @param moduleVersion - the module and its version, as `path@version`.
   * @param command - the Go command that failed.
   * @param reason - what Go said, ending without a full stop.
   */
  constructor(
    readonly moduleVersion: string,
    command: string,
    reason: string,
  ) {
    super(`the CLI does not build with ${moduleVersion}, '${command}' says: ${reason}.`);
  }
}
