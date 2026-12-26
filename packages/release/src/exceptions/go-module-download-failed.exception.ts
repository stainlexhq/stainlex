import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when Go could not load a released module, which a generated CLI must require (F38, M10 task 833): the tag is not on
 * the module proxy yet, the module is private to this machine, or Go did not start.
 *
 * @remarks
 * Exit `1`, a failed step. The Go SDK is released by then; running the release again does only what is left.
 */
export class GoModuleDownloadFailedException extends DomainException {
  readonly code = 'goModuleDownloadFailed';

  readonly exitCode = 1;

  /**
   * @param moduleVersion - the module and its version, as `path@version`.
   * @param attempts - how often Go was asked.
   * @param reason - what Go said last, ending without a full stop.
   */
  constructor(
    readonly moduleVersion: string,
    attempts: number,
    reason: string,
  ) {
    super(
      `Go cannot load ${moduleVersion} (${String(attempts)} attempts): ${reason}. A new tag can take 30 minutes to reach the public module proxy; a private Go SDK needs GOPRIVATE and a git login in this job.`,
    );
  }
}
