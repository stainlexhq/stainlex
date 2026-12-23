import type { IParityCheckEnvironmentLease } from '../interfaces/i-parity-check-environment-lease.js';

/**
 * Hands the parity compile check the Python check environment it type-checks in (M18 task 1357): the
 * cached uv environment and the pinned pyright `build` and `diff` use, so no pyright on `PATH` is
 * ever run.
 *
 * @remarks
 * A port because the environment is prepared by the core package, which depends on this one.
 */
export interface IParityCheckEnvironmentLessor {
  /**
   * Takes the check environment of a target's new SDK, held until the lease is released.
   *
   * @param target - the target whose tests are type-checked.
   * @param sdkPath - the new SDK's directory, which keys the environment.
   * @returns the lease, with no environment for a target that needs none.
   * @throws BaselineCheckUnavailableException when the target needs an environment that could not be had.
   */
  lease(target: string, sdkPath: string): Promise<IParityCheckEnvironmentLease>;
}
