import type { ITargetWriter } from '@stainlex/writer-kit';

/**
 * One prepared target whose check environment is asked for.
 */
export interface ICheckEnvironmentRequest {
  /** The target's writer, whose check commands say whether an environment is needed. */
  writer: ITargetWriter;
  /** The prepared SDK directory, whose `pyproject.toml` and lock key the environment. */
  sdkPath: string;
  /** Whether `build --offline` is on: only a cached environment is used, and nothing is installed. */
  isOffline: boolean;
  /**
   * Whether the Warning of a target that could not be checked is left out: a caller that reports the
   * lease's `uncheckedReason` itself (`diff --breaking`'s baseline check, which is no build) sets it, and the
   * reason then names the failure in full. An Error for a cold `--offline` cache is raised either way.
   */
  isWarningSilenced?: boolean;
}
