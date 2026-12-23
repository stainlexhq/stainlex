import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a target's check environment cannot be had: it is not in the cache under `--offline`, or
 * installing or relinking it failed (M18 task 1350, design 3 §9.2).
 *
 * @remarks
 * It never leaves `PythonCheckEnvironmentService`, which reports it as the diagnostic
 * `Toolchain/EnvironmentUnavailable` (`diagnosticCode`): an Error when the cache is cold under
 * `--offline`, so the target is not written, and otherwise a Warning, so the SDK is written unchecked
 * (ruling on task 1350, Q5). Exit `1` were it ever to escape: the user can act on it.
 */
export class CheckEnvironmentUnavailableException extends DomainException {
  readonly code = 'checkEnvironmentUnavailable';

  readonly exitCode = 1;

  /** The catalogue code this failure is reported as. */
  readonly diagnosticCode = 'Toolchain/EnvironmentUnavailable';

  /**
   * @param reason - what is missing or what failed, worded to follow "the SDK was not checked: ".
   * @param isCacheCold - whether the environment or the pinned pyright is not in the cache, so only an
   *   install could give it.
   */
  constructor(
    reason: string,
    readonly isCacheCold: boolean,
  ) {
    super(reason);
  }
}
