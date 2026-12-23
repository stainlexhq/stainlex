import type { CheckEnvironmentState } from '../enums/check-environment-state.enum.js';
import type { ICheckEnvironment } from './i-check-environment.js';

/**
 * A target's check environment, held for its checks until `release` is called.
 */
export interface ICheckEnvironmentLease {
  /** How the environment ended up. */
  state: CheckEnvironmentState;
  /** The environment, when `state` is `ready`; otherwise `null`. */
  environment: ICheckEnvironment | null;
  /**
   * Why the checks are not run, for the build summary (`uv was not found`), when `state` is
   * `notChecked`; otherwise `null`.
   */
  uncheckedReason: string | null;
  /** Gives up the environment's lock; a no-op for a lease that holds none. Never rejects. */
  release(): Promise<void>;
}
