import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when Go could not give the hashes of a released module, which a generated CLI's `go.sum` must hold (F38, M10
 * task 833): the tag is not on the module proxy yet, the module is private to this machine, or Go did not start.
 *
 * @remarks
 * Exit `1`, a failed step. The Go SDK is released by then; running the release again does only what is left.
 */
export class GoModuleDownloadFailedException extends DomainException {
  readonly code = 'goModuleDownloadFailed';

  readonly exitCode = 1;

  /**
   * @param moduleVersion - the module and its version, as `path@version`.
   * @param reason - what Go said, ending without a full stop.
   */
  constructor(
    readonly moduleVersion: string,
    reason: string,
  ) {
    super(`Go could not give the hashes of ${moduleVersion}: ${reason}.`);
  }
}
