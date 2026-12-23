/**
 * How a target's check environment ended up before its checks (M18 task 1350, design 3 §9.2).
 */
export enum CheckEnvironmentState {
  /** The target's commands need no environment: they run on toolchains found as they are. */
  notNeeded = 'notNeeded',
  /** The environment is ready and locked for this target's checks. */
  ready = 'ready',
  /**
   * The environment could not be had without failing the build (uv not found, an online install that
   * failed): a Warning was raised, the checks are not run and the SDK is still written.
   */
  notChecked = 'notChecked',
  /**
   * Under `--offline`, the environment is not in the cache: an Error was raised and the target is not
   * written.
   */
  unavailable = 'unavailable',
}
