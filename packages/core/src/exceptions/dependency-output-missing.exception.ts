import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a target is built, but the target it is built on (the CLI's Go SDK) is neither built in the same
 * run nor, for a plain build, on disk from an earlier one.
 *
 * @remarks
 * Exit `2`, invalid usage: the run left out a target that the other one needs. `--integrate` needs both in one
 * run, because the CLI is checked against the Go SDK that run integrated, never against what the clone has checked out.
 */
export class DependencyOutputMissingException extends DomainException {
  readonly code = 'dependencyOutputMissing';

  readonly exitCode = 2;

  /**
   * @param target - the target that cannot be built, for example `cli`.
   * @param dependency - the target it is built on, for example `go`.
   */
  constructor(
    readonly target: string,
    readonly dependency: string,
  ) {
    super(
      `The ${target} target is built on the ${dependency} target, which this run does not build. Build both: add --target ${dependency}, or leave --target out to build every target.`,
    );
  }
}
