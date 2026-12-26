import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when `build --integrate` is given an output path that is not a clone of the target's
 * `production_repo` it can commit onto: no `production_repo`, a path that is not the top of a Git
 * repository, an `origin` that is not that repository, or a `generated` branch that is checked out.
 *
 * @remarks
 * Exit `2`, invalid usage: the workspace file or the config points the integration at the wrong
 * directory. It is raised before anything is built or written, so nothing changes.
 */
export class IntegrateRepoInvalidException extends DomainException {
  readonly code = 'integrateRepoInvalid';

  readonly exitCode = 2;

  /**
   * @param target - the target whose output path is wrong, for example `typescript`.
   * @param outputPath - the output path, as the workspace gave it.
   * @param reason - what is wrong, worded for the user and ending without a full stop.
   */
  constructor(
    readonly target: string,
    readonly outputPath: string,
    readonly reason: string,
  ) {
    super(
      `Cannot integrate the ${target} target at ${outputPath}: ${reason}. With --integrate, the target's output_path must be a clone of its production_repo.`,
      [outputPath],
    );
  }
}
